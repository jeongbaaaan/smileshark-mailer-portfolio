import pg from 'pg';

/**
 * 비동기 Postgres 데이터 계층 (ADR-0015). 기존 better-sqlite3(동기)를 대체한다.
 *
 * - 프로덕션: Supabase Postgres (`createDatabase(DATABASE_URL)`).
 * - 테스트: pg-mem 인메모리 Postgres (`dbFromPool` — tests/helpers/db.ts).
 *
 * SQL은 `@name` 명명 파라미터를 쓰고, 내부에서 `$1..$n`으로 변환한다(기존 SQLite
 * 코드 스타일 유지). 다중 문장 스키마 적용은 `exec()`(파라미터 변환 없음)로 한다.
 */

const { Pool } = pg;

/**
 * 도메인 타입은 모든 시각을 ISO 문자열로 다룬다. 드라이버(pg / pg-mem)마다 timestamp를
 * Date로 돌려주므로, 계층에서 Date → ISO 문자열로 정규화해 일관성을 보장한다.
 */
function normalizeRow<T>(row: T): T {
  const r = row as Record<string, unknown>;
  for (const key in r) {
    if (r[key] instanceof Date) r[key] = (r[key] as Date).toISOString();
  }
  return row;
}

export interface Db {
  /** SELECT — 행 배열 반환. */
  query<T = Record<string, unknown>>(
    sql: string,
    params?: Record<string, unknown>,
  ): Promise<T[]>;
  /** SELECT — 첫 행 또는 undefined. */
  queryOne<T = Record<string, unknown>>(
    sql: string,
    params?: Record<string, unknown>,
  ): Promise<T | undefined>;
  /** INSERT/UPDATE/DELETE — 영향받은 행 수. INSERT 후 id가 필요하면 query()+RETURNING 사용. */
  execute(sql: string, params?: Record<string, unknown>): Promise<number>;
  /** 파라미터 없는 raw SQL(스키마/시드 등 다중 문장). */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

/** `@name` → `$n` 변환 + 값 배열 생성. 같은 이름은 같은 $n으로 재사용. */
function build(
  sql: string,
  params: Record<string, unknown> = {},
): { text: string; values: unknown[] } {
  const values: unknown[] = [];
  const idx = new Map<string, number>();
  const text = sql.replace(/@([a-zA-Z_][a-zA-Z0-9_]*)/g, (_m, key: string) => {
    if (!idx.has(key)) {
      values.push(params[key] === undefined ? null : params[key]);
      idx.set(key, values.length);
    }
    return `$${idx.get(key)}`;
  });
  return { text, values };
}

class PoolDb implements Db {
  constructor(private pool: pg.Pool) {}

  async query<T = Record<string, unknown>>(
    sql: string,
    params?: Record<string, unknown>,
  ): Promise<T[]> {
    const { text, values } = build(sql, params);
    const res = await this.pool.query(text, values);
    return (res.rows as T[]).map(normalizeRow);
  }

  async queryOne<T = Record<string, unknown>>(
    sql: string,
    params?: Record<string, unknown>,
  ): Promise<T | undefined> {
    return (await this.query<T>(sql, params))[0];
  }

  async execute(sql: string, params?: Record<string, unknown>): Promise<number> {
    const { text, values } = build(sql, params);
    const res = await this.pool.query(text, values);
    return res.rowCount ?? 0;
  }

  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

/**
 * 프로덕션 연결 — Supabase 등 Postgres 연결 문자열.
 *
 * Supabase는 TLS 연결을 요구하지만, 프록시(pooler)가 제시하는 인증서 체인이
 * Node의 기본 CA 목록으로 검증되지 않는 경우가 있다(자체 서명 체인). 개인용
 * 단일 사용자 앱이므로 `rejectUnauthorized: false`로 암호화는 유지하되 체인
 * 검증은 완화한다 — 전송 구간은 여전히 암호화됨(중간자 공격보다 실질 위협이
 * 낮은 개인 용도로 수용). 로컬 pg-mem 테스트는 이 경로를 타지 않는다.
 */
export function createDatabase(connectionString: string): Db {
  return new PoolDb(
    new Pool({ connectionString, ssl: { rejectUnauthorized: false } }),
  );
}

/** 이미 만든 Pool(예: pg-mem 어댑터)로 Db 생성. */
export function dbFromPool(pool: pg.Pool): Db {
  return new PoolDb(pool);
}

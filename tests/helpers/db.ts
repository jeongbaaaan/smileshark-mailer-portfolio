import { newDb } from 'pg-mem';
import type { Pool } from 'pg';
import { dbFromPool, type Db } from '@server/infra/db';
import { readSchemaSql } from '@server/infra/db/migrate';

/**
 * 매 테스트용 fresh 인메모리 Postgres(pg-mem) + 스키마/시드 적용(ADR-0015).
 * 네트워크·파일에 닿지 않아 병렬 테스트가 안전하다. 최종 검증은 실제 Supabase 기준.
 */
export async function createTestDb(): Promise<Db> {
  const mem = newDb();
  mem.public.none(readSchemaSql()); // 다중 문장 스키마 + 시드 실행
  const adapter = mem.adapters.createPg();
  const pool = new adapter.Pool() as unknown as Pool;
  return dbFromPool(pool);
}

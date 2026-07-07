import { describe, it, expect } from 'vitest';
import { createTestDb } from '../helpers/db';

/**
 * Postgres 통합 스키마(schema.sql) 검증 — pg-mem 기준(ADR-0015).
 * 최종 검증은 실제 Supabase 대상.
 */
describe('schema', () => {
  it('creates all tables', async () => {
    const db = await createTestDb();
    for (const table of [
      'customer',
      'contact',
      'cc_preset',
      'attachment',
      'template',
      'template_attachment',
      'send_history',
      'send_history_attachment',
    ]) {
      // 존재하지 않으면 query가 reject된다.
      await expect(db.query(`SELECT * FROM ${table} LIMIT 0`)).resolves.toBeDefined();
    }
  });

  it('seeds the three starter templates', async () => {
    const db = await createTestDb();
    const rows = await db.query<{ name: string }>('SELECT name FROM template');
    const names = rows.map((r) => r.name);
    expect(rows.length).toBe(3);
    expect(names).toContain('AWS 파트너 제안·미팅 요청');
    expect(names).toContain('계정 초대 링크·후속 절차 안내');
    expect(names).toContain('AWS 파트너십 미팅 공유');
  });

  it('customer starts with pipeline columns (stage nullable)', async () => {
    const db = await createTestDb();
    await db.execute('INSERT INTO customer(company_name) VALUES (@n)', {
      n: 'Acme',
    });
    const row = await db.queryOne<{ stage: string | null }>(
      'SELECT stage FROM customer WHERE company_name = @n',
      { n: 'Acme' },
    );
    expect(row?.stage ?? null).toBeNull();
  });
});

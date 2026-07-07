import {
  describe,
  it,
  expect,
  afterEach,
  beforeEach,
} from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '@web/index';
import { createTestDb } from '../helpers/db';
import type { Db } from '@server/infra/db';

describe('GET /api/health (regression from Slice 0)', () => {
  let app: FastifyInstance;
  let db: Db;

  beforeEach(async () => {
    db = await createTestDb();
    app = await buildServer({ db, loggerLevel: 'silent' });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await db.close();
  });

  it('returns 200 with ok:true and ISO timestamp', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; ts: string };
    expect(body.ok).toBe(true);
    expect(new Date(body.ts).toISOString()).toBe(body.ts);
  });

  it('still works after several queries to other routes', async () => {
    // 다른 라우트들을 호출한 뒤에도 health가 살아있는지 회귀 확인.
    await app.inject({ method: 'GET', url: '/api/customers' });
    await app.inject({
      method: 'POST',
      url: '/api/customers',
      payload: { company_name: 'Acme' },
    });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().ok).toBe(true);
  });
});

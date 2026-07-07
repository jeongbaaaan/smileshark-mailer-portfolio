import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
} from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '@web/index';
import { createTestDb } from '../helpers/db';
import type { Db } from '@server/infra/db';

describe('Customer routes', () => {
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

  it('GET /api/customers returns [] initially', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/customers' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it('POST /api/customers creates and returns 201', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/customers',
      payload: { company_name: '이브이앤솔루션', domain: 'evnsolution.com' },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.company_name).toBe('이브이앤솔루션');
    expect(body.id).toBeGreaterThan(0);
  });

  it('POST without company_name → 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/customers',
      payload: { company_name: '' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('BadRequest');
  });

  it('POST with empty body → 400 (no silent accept)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/customers',
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it('PUT with empty body → 400 (no silent no-op)', async () => {
    const c = (
      await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { company_name: 'Acme' },
      })
    ).json();
    const res = await app.inject({
      method: 'PUT',
      url: `/api/customers/${c.id}`,
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it('GET /api/customers/:id returns customer with contacts', async () => {
    const created = (
      await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { company_name: 'Acme' },
      })
    ).json();
    await app.inject({
      method: 'POST',
      url: `/api/customers/${created.id}/contacts`,
      payload: { name: '이지인', email: 'jiin@a.com' },
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/customers/${created.id}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.contacts).toHaveLength(1);
    expect(body.contacts[0].email).toBe('jiin@a.com');
    expect(body.contacts[0].is_primary).toBe(false);
  });

  it('GET /api/customers/:id with missing id → 404', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/customers/999' });
    expect(res.statusCode).toBe(404);
  });

  it('GET /api/customers/:id with non-numeric id → 400', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/customers/abc',
    });
    expect(res.statusCode).toBe(400);
  });

  it('PUT /api/customers/:id updates fields', async () => {
    const c = (
      await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { company_name: 'Acme', domain: 'old.com' },
      })
    ).json();
    const res = await app.inject({
      method: 'PUT',
      url: `/api/customers/${c.id}`,
      payload: { domain: 'new.com' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().domain).toBe('new.com');
    expect(res.json().company_name).toBe('Acme');
  });

  it('DELETE /api/customers/:id removes it and returns 204', async () => {
    const c = (
      await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { company_name: 'Acme' },
      })
    ).json();
    const del = await app.inject({
      method: 'DELETE',
      url: `/api/customers/${c.id}`,
    });
    expect(del.statusCode).toBe(204);

    const get = await app.inject({
      method: 'GET',
      url: `/api/customers/${c.id}`,
    });
    expect(get.statusCode).toBe(404);
  });

  it('POST /api/customers/:id/contacts creates contact and returns 201', async () => {
    const c = (
      await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { company_name: 'Acme' },
      })
    ).json();
    const res = await app.inject({
      method: 'POST',
      url: `/api/customers/${c.id}/contacts`,
      payload: { name: 'A', email: 'a@a.com', is_primary: true },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().is_primary).toBe(true);
    expect(res.json().customer_id).toBe(c.id);
  });

  it('duplicate email → 409', async () => {
    const c = (
      await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { company_name: 'Acme' },
      })
    ).json();
    await app.inject({
      method: 'POST',
      url: `/api/customers/${c.id}/contacts`,
      payload: { name: 'A', email: 'a@a.com' },
    });
    const res = await app.inject({
      method: 'POST',
      url: `/api/customers/${c.id}/contacts`,
      payload: { name: 'B', email: 'a@a.com' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('Conflict');
  });
});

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

describe('Contact routes', () => {
  let app: FastifyInstance;
  let db: Db;
  let customerId: number;
  let contactId: number;

  beforeEach(async () => {
    db = await createTestDb();
    app = await buildServer({ db, loggerLevel: 'silent' });
    await app.ready();

    const customer = (
      await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { company_name: 'Acme' },
      })
    ).json();
    customerId = customer.id;

    const contact = (
      await app.inject({
        method: 'POST',
        url: `/api/customers/${customerId}/contacts`,
        payload: { name: 'Alice', email: 'alice@a.com' },
      })
    ).json();
    contactId = contact.id;
  });

  afterEach(async () => {
    await app.close();
    await db.close();
  });

  it('PUT /api/contacts/:id updates a contact', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/api/contacts/${contactId}`,
      payload: { role: 'PM', is_primary: true },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.role).toBe('PM');
    expect(body.is_primary).toBe(true);
  });

  it('PUT with empty body → 400 (no silent no-op)', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/api/contacts/${contactId}`,
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it('PUT to missing contact → 404', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/contacts/999',
      payload: { name: 'X' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('PUT with invalid email → 400', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/api/contacts/${contactId}`,
      payload: { email: 'invalid' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('DELETE /api/contacts/:id removes the contact', async () => {
    const del = await app.inject({
      method: 'DELETE',
      url: `/api/contacts/${contactId}`,
    });
    expect(del.statusCode).toBe(204);

    // customer detail no longer has it
    const detail = await app.inject({
      method: 'GET',
      url: `/api/customers/${customerId}`,
    });
    expect(detail.json().contacts).toEqual([]);
  });

  it('DELETE missing → 404', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/contacts/999',
    });
    expect(res.statusCode).toBe(404);
  });
});

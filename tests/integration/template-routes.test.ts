import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '@web/index';
import { createTestDb } from '../helpers/db';
import type { Db } from '@server/infra/db';
import type { Template, TemplateSummary } from '@shared/types';

describe('Template routes', () => {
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

  describe('GET /api/templates', () => {
    it('returns seed template in list', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/templates' });
      expect(res.statusCode).toBe(200);
      const body = res.json() as TemplateSummary[];
      expect(Array.isArray(body)).toBe(true);
      expect(body.some((t) => t.name === 'AWS 파트너십 미팅 공유')).toBe(true);
    });

    it('list items do not include body_html_template', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/templates' });
      const body = res.json() as TemplateSummary[];
      for (const t of body) {
        expect(t).not.toHaveProperty('body_html_template');
      }
    });
  });

  describe('POST /api/templates', () => {
    it('creates a template and returns 201', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/templates',
        payload: {
          name: '계약 안내',
          subject_template: '[스마일샤크] 계약 안내드립니다',
          body_html_template: '<p>안녕하세요</p>',
        },
      });
      expect(res.statusCode).toBe(201);
      const body = res.json() as Template;
      expect(body.id).toBeGreaterThan(0);
      expect(body.name).toBe('계약 안내');
      expect(body.body_html_template).toBe('<p>안녕하세요</p>');
    });

    it('returns 400 when name is missing', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/templates',
        payload: { name: '', subject_template: 'S' },
      });
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when subject_template is missing', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/templates',
        payload: { name: 'T', subject_template: '' },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('GET /api/templates/:id', () => {
    it('returns full template including body', async () => {
      const created = await app.inject({
        method: 'POST',
        url: '/api/templates',
        payload: { name: 'Full', subject_template: 'S', body_html_template: '<p>body</p>' },
      });
      const id = (created.json() as Template).id;

      const res = await app.inject({ method: 'GET', url: `/api/templates/${id}` });
      expect(res.statusCode).toBe(200);
      const body = res.json() as Template;
      expect(body.body_html_template).toBe('<p>body</p>');
    });

    it('returns 404 for unknown id', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/templates/99999' });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('PUT /api/templates/:id', () => {
    it('updates name and returns updated template', async () => {
      const created = await app.inject({
        method: 'POST',
        url: '/api/templates',
        payload: { name: 'Old', subject_template: 'S' },
      });
      const id = (created.json() as Template).id;

      const res = await app.inject({
        method: 'PUT',
        url: `/api/templates/${id}`,
        payload: { name: 'New' },
      });
      expect(res.statusCode).toBe(200);
      expect((res.json() as Template).name).toBe('New');
    });

    it('returns 404 for unknown id', async () => {
      const res = await app.inject({
        method: 'PUT',
        url: '/api/templates/99999',
        payload: { name: 'x' },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('DELETE /api/templates/:id', () => {
    it('removes template and returns 204', async () => {
      const created = await app.inject({
        method: 'POST',
        url: '/api/templates',
        payload: { name: 'ToDelete', subject_template: 'S' },
      });
      const id = (created.json() as Template).id;

      const del = await app.inject({ method: 'DELETE', url: `/api/templates/${id}` });
      expect(del.statusCode).toBe(204);

      const get = await app.inject({ method: 'GET', url: `/api/templates/${id}` });
      expect(get.statusCode).toBe(404);
    });

    it('returns 404 for unknown id', async () => {
      const res = await app.inject({ method: 'DELETE', url: '/api/templates/99999' });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('Regression: Slice 0/1/2 routes still work', () => {
    it('health still responds', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/health' });
      expect(res.statusCode).toBe(200);
    });

    it('customers still work', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/customers' });
      expect(res.statusCode).toBe(200);
    });
  });
});

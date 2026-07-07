import { describe, it, expect, beforeEach } from 'vitest';
import { TemplateCrudService } from '@server/services/TemplateCrudService';
import { NotFoundError, ValidationError } from '@server/errors';
import { createTestDb } from '../helpers/db';
import type { Db } from '@server/infra/db';

describe('TemplateCrudService', () => {
  let db: Db;
  let svc: TemplateCrudService;

  beforeEach(async () => {
    db = await createTestDb();
    svc = new TemplateCrudService(db);
  });

  describe('create', () => {
    it('persists a template and returns full record with timestamps', async () => {
      const t = await svc.create({
        name: 'AWS 파트너십 미팅',
        subject_template: '[스마일샤크] AWS 미팅 공유',
        body_html_template: '<p>안녕하세요</p>',
      });

      expect(t.id).toBeGreaterThan(0);
      expect(t.name).toBe('AWS 파트너십 미팅');
      expect(t.subject_template).toBe('[스마일샤크] AWS 미팅 공유');
      expect(t.body_html_template).toBe('<p>안녕하세요</p>');
      expect(t.created_at).toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(t.updated_at).toMatch(/\d{4}-\d{2}-\d{2}/);
    });

    it('defaults body_html_template to empty string', async () => {
      const t = await svc.create({ name: 'Empty', subject_template: 'Subject' });
      expect(t.body_html_template).toBe('');
    });

    it('trims name and subject_template', async () => {
      const t = await svc.create({
        name: '  미팅 공유  ',
        subject_template: '  [SS] 미팅  ',
      });
      expect(t.name).toBe('미팅 공유');
      expect(t.subject_template).toBe('[SS] 미팅');
    });

    it('rejects blank name', async () => {
      await expect(
        svc.create({ name: '   ', subject_template: 'subject' }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects blank subject_template', async () => {
      await expect(
        svc.create({ name: 'ok', subject_template: '' }),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe('list', () => {
    it('returns summaries without body_html_template, sorted by name', async () => {
      const before = (await svc.list()).length;
      await svc.create({ name: 'Z 마지막', subject_template: 's', body_html_template: '<p>body</p>' });
      await svc.create({ name: 'A 첫번째', subject_template: 's' });

      const list = await svc.list();
      expect(list).toHaveLength(before + 2);
      const names = list.map((t) => t.name);
      expect(names.indexOf('A 첫번째')).toBeLessThan(names.indexOf('Z 마지막'));
      for (const item of list) {
        expect(item).not.toHaveProperty('body_html_template');
      }
    });

    it('returns seed templates', async () => {
      const list = await svc.list();
      expect(list.some((t) => t.name === 'AWS 파트너십 미팅 공유')).toBe(true);
    });
  });

  describe('get', () => {
    it('returns full template including body_html_template', async () => {
      const created = await svc.create({
        name: 'Full',
        subject_template: 'Subject',
        body_html_template: '<p>본문</p>',
      });

      const fetched = await svc.get(created.id);
      expect(fetched).not.toBeNull();
      expect(fetched!.body_html_template).toBe('<p>본문</p>');
    });

    it('returns null for unknown id', async () => {
      expect(await svc.get(99999)).toBeNull();
    });
  });

  describe('update', () => {
    it('updates name, subject, and body independently', async () => {
      const t = await svc.create({ name: 'Old', subject_template: 'Old subject', body_html_template: '<p>old</p>' });

      const updated = await svc.update(t.id, { name: 'New' });
      expect(updated.name).toBe('New');
      expect(updated.subject_template).toBe('Old subject');
      expect(updated.body_html_template).toBe('<p>old</p>');
    });

    it('updates body_html_template without touching name or subject', async () => {
      const t = await svc.create({ name: 'T', subject_template: 'S', body_html_template: '<p>v1</p>' });
      const updated = await svc.update(t.id, { body_html_template: '<p>v2</p>' });
      expect(updated.body_html_template).toBe('<p>v2</p>');
      expect(updated.name).toBe('T');
    });

    it('bumps updated_at', async () => {
      const t = await svc.create({ name: 'T', subject_template: 'S' });
      await new Promise((r) => setTimeout(r, 20));
      const updated = await svc.update(t.id, { name: 'T2' });
      expect(new Date(updated.updated_at).getTime()).toBeGreaterThanOrEqual(
        new Date(t.updated_at).getTime(),
      );
    });

    it('rejects blank name on update', async () => {
      const t = await svc.create({ name: 'T', subject_template: 'S' });
      await expect(svc.update(t.id, { name: '  ' })).rejects.toThrow(
        ValidationError,
      );
    });

    it('throws NotFoundError for unknown id', async () => {
      await expect(svc.update(99999, { name: 'x' })).rejects.toThrow(
        NotFoundError,
      );
    });
  });

  describe('category (ADR-0013)', () => {
    it('defaults category to 기타 when not provided', async () => {
      const t = await svc.create({ name: '무단계', subject_template: 's' });
      expect(t.category).toBe('기타');
    });

    it('persists a provided category', async () => {
      const t = await svc.create({
        name: '제안 템플릿',
        subject_template: 's',
        category: '제안',
      });
      expect(t.category).toBe('제안');
      expect((await svc.get(t.id))!.category).toBe('제안');
    });

    it('rejects an unknown category', async () => {
      await expect(
        svc.create({ name: 'x', subject_template: 's', category: '없는단계' as never }),
      ).rejects.toThrow(ValidationError);
    });

    it('list surfaces category for grouping', async () => {
      const list = await svc.list();
      const seed = list.find((t) => t.name === 'AWS 파트너십 미팅 공유');
      expect(seed?.category).toBe('미팅후속');
    });
  });

  describe('variables_schema', () => {
    it('round-trips declared variables', async () => {
      const t = await svc.create({
        name: '변수 템플릿',
        subject_template: '{{고객사명}}',
        variables_schema: [
          { key: '고객사명', label: '고객사명', required: true, type: 'text' },
        ],
      });
      const full = await svc.get(t.id);
      expect(full!.variables_schema).toEqual([
        { key: '고객사명', label: '고객사명', required: true, type: 'text' },
      ]);
    });

    it('defaults to an empty array', async () => {
      const t = await svc.create({ name: '빈변수', subject_template: 's' });
      expect((await svc.get(t.id))!.variables_schema).toEqual([]);
    });
  });

  describe('seed: [첫접촉] AWS 파트너 제안', () => {
    it('is present with category 첫접촉 and 3 variables', async () => {
      const summary = (await svc.list()).find(
        (t) => t.name === 'AWS 파트너 제안·미팅 요청',
      );
      expect(summary?.category).toBe('첫접촉');

      const full = await svc.get(summary!.id);
      expect(full!.variables_schema.map((v) => v.key)).toEqual([
        '고객사명',
        '담당자명',
        '제안월',
      ]);
      expect(full!.body_html_template).toContain('{{고객사명}}');
      expect(full!.body_html_template).toContain('김민준');
    });
  });

  describe('delete', () => {
    it('removes the template', async () => {
      const t = await svc.create({ name: 'T', subject_template: 'S' });
      await svc.delete(t.id);
      expect(await svc.get(t.id)).toBeNull();
    });

    it('throws NotFoundError for unknown id', async () => {
      await expect(svc.delete(99999)).rejects.toThrow(NotFoundError);
    });
  });
});

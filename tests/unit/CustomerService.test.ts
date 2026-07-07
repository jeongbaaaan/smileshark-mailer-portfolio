import { describe, it, expect, beforeEach } from 'vitest';
import { CustomerService } from '@server/services/CustomerService';
import { ContactService } from '@server/services/ContactService';
import { NotFoundError, ValidationError } from '@server/errors';
import { createTestDb } from '../helpers/db';
import type { Db } from '@server/infra/db';

describe('CustomerService', () => {
  let db: Db;
  let svc: CustomerService;
  let contactSvc: ContactService;

  beforeEach(async () => {
    db = await createTestDb();
    svc = new CustomerService(db);
    contactSvc = new ContactService(db);
  });

  describe('create', () => {
    it('persists a customer and returns it with timestamps', async () => {
      const created = await svc.create({
        company_name: '이브이앤솔루션',
        domain: 'evnsolution.com',
      });

      expect(created.id).toBeGreaterThan(0);
      expect(created.company_name).toBe('이브이앤솔루션');
      expect(created.domain).toBe('evnsolution.com');
      expect(created.aws_account_id).toBeNull();
      expect(created.notes).toBeNull();
      expect(created.created_at).toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(created.updated_at).toMatch(/\d{4}-\d{2}-\d{2}/);
    });

    it('trims whitespace and converts empty strings to null', async () => {
      const created = await svc.create({
        company_name: '  Acme  ',
        domain: '   ',
        notes: '',
      });
      expect(created.company_name).toBe('Acme');
      expect(created.domain).toBeNull();
      expect(created.notes).toBeNull();
    });

    it('rejects empty company_name', async () => {
      await expect(svc.create({ company_name: '   ' })).rejects.toThrow(
        ValidationError,
      );
      await expect(svc.create({ company_name: '' })).rejects.toThrow(
        ValidationError,
      );
    });
  });

  describe('list', () => {
    it('returns empty array when no customers', async () => {
      expect(await svc.list()).toEqual([]);
    });

    it('returns customers sorted by company_name (case-insensitive)', async () => {
      await svc.create({ company_name: 'Bravo' });
      await svc.create({ company_name: 'alpha' });
      await svc.create({ company_name: 'Charlie' });

      const names = (await svc.list()).map((c) => c.company_name);
      expect(names).toEqual(['alpha', 'Bravo', 'Charlie']);
    });
  });

  describe('get / getWithContacts', () => {
    it('returns null for missing id', async () => {
      expect(await svc.get(999)).toBeNull();
      expect(await svc.getWithContacts(999)).toBeNull();
    });

    it('returns customer with empty contacts when none', async () => {
      const c = await svc.create({ company_name: 'Acme' });
      const result = await svc.getWithContacts(c.id);
      expect(result).not.toBeNull();
      expect(result!.contacts).toEqual([]);
    });

    it('returns contacts sorted by is_primary DESC then name', async () => {
      const c = await svc.create({ company_name: 'Acme' });
      await contactSvc.create({ customer_id: c.id, name: 'Zed', email: 'zed@a.com' });
      await contactSvc.create({ customer_id: c.id, name: 'Alice', email: 'alice@a.com' });
      await contactSvc.create({
        customer_id: c.id,
        name: 'Bob',
        email: 'bob@a.com',
        is_primary: true,
      });

      const result = await svc.getWithContacts(c.id);
      expect(result!.contacts.map((x) => x.name)).toEqual(['Bob', 'Alice', 'Zed']);
      expect(result!.contacts[0]!.is_primary).toBe(true);
      expect(result!.contacts[1]!.is_primary).toBe(false);
    });
  });

  describe('update', () => {
    it('updates only provided fields', async () => {
      const c = await svc.create({
        company_name: 'Acme',
        domain: 'old.com',
        notes: 'old notes',
      });
      const updated = await svc.update(c.id, { domain: 'new.com' });
      expect(updated.domain).toBe('new.com');
      expect(updated.company_name).toBe('Acme');
      expect(updated.notes).toBe('old notes');
    });

    it('accepts null to clear an optional field', async () => {
      const c = await svc.create({ company_name: 'Acme', domain: 'a.com' });
      const updated = await svc.update(c.id, { domain: null });
      expect(updated.domain).toBeNull();
    });

    it('throws NotFoundError for missing id', async () => {
      await expect(svc.update(999, { company_name: 'x' })).rejects.toThrow(
        NotFoundError,
      );
    });

    it('rejects empty company_name', async () => {
      const c = await svc.create({ company_name: 'Acme' });
      await expect(
        svc.update(c.id, { company_name: '   ' }),
      ).rejects.toThrow(ValidationError);
    });

    it('bumps updated_at', async () => {
      const c = await svc.create({ company_name: 'Acme' });
      await new Promise((r) => setTimeout(r, 20));
      const updated = await svc.update(c.id, { notes: 'changed' });
      expect(new Date(updated.updated_at).getTime()).toBeGreaterThanOrEqual(
        new Date(c.updated_at).getTime(),
      );
    });
  });

  describe('delete', () => {
    it('removes the customer', async () => {
      const c = await svc.create({ company_name: 'Acme' });
      await svc.delete(c.id);
      expect(await svc.get(c.id)).toBeNull();
    });

    it('cascades to contacts (FK ON DELETE CASCADE)', async () => {
      const c = await svc.create({ company_name: 'Acme' });
      await contactSvc.create({ customer_id: c.id, name: 'A', email: 'a@a.com' });
      await contactSvc.create({ customer_id: c.id, name: 'B', email: 'b@a.com' });
      await svc.delete(c.id);

      const remaining = await db.queryOne<{ n: number }>(
        'SELECT COUNT(*)::int AS n FROM contact',
      );
      expect(remaining!.n).toBe(0);
    });

    it('throws NotFoundError for missing id', async () => {
      await expect(svc.delete(999)).rejects.toThrow(NotFoundError);
    });
  });

  describe('pipeline (ADR-0014)', () => {
    it('new customers start cold (stage null)', async () => {
      const c = await svc.create({ company_name: '콜드회사' });
      expect(c.stage).toBeNull();
      expect(c.next_action).toBeNull();
    });

    it('promotes a customer by setting stage + next action', async () => {
      const c = await svc.create({ company_name: '메가존' });
      const updated = await svc.update(c.id, {
        stage: '초도미팅',
        next_action: '제안서 준비',
        next_action_date: '2026-07-10',
      });
      expect(updated.stage).toBe('초도미팅');
      expect(updated.next_action).toBe('제안서 준비');
      expect(updated.next_action_date).toBe('2026-07-10');
    });

    it('moves stage without touching other fields', async () => {
      const c = await svc.create({ company_name: '이동회사' });
      await svc.update(c.id, { stage: '제안', next_action: '견적 발송' });
      const moved = await svc.update(c.id, { stage: '계약' });
      expect(moved.stage).toBe('계약');
      expect(moved.next_action).toBe('견적 발송');
    });

    it('rejects an unknown stage', async () => {
      const c = await svc.create({ company_name: 'x' });
      await expect(
        svc.update(c.id, { stage: '없는단계' as never }),
      ).rejects.toThrow(ValidationError);
    });

    it('demotes back to cold with stage null', async () => {
      const c = await svc.create({ company_name: 'y' });
      await svc.update(c.id, { stage: '초도미팅' });
      const demoted = await svc.update(c.id, { stage: null });
      expect(demoted.stage).toBeNull();
    });
  });
});

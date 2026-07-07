import { describe, it, expect, beforeEach } from 'vitest';
import { CustomerService } from '@server/services/CustomerService';
import { ContactService } from '@server/services/ContactService';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@server/errors';
import { createTestDb } from '../helpers/db';
import type { Db } from '@server/infra/db';
import type { Customer } from '@shared/types';

describe('ContactService', () => {
  let db: Db;
  let svc: ContactService;
  let customer: Customer;

  beforeEach(async () => {
    db = await createTestDb();
    svc = new ContactService(db);
    const customerSvc = new CustomerService(db);
    customer = await customerSvc.create({ company_name: 'Acme' });
  });

  describe('create', () => {
    it('creates a contact under a customer', async () => {
      const c = await svc.create({
        customer_id: customer.id,
        name: '이지인',
        email: 'jiin@evnsolution.com',
      });
      expect(c.id).toBeGreaterThan(0);
      expect(c.name).toBe('이지인');
      expect(c.email).toBe('jiin@evnsolution.com');
      expect(c.is_primary).toBe(false);
    });

    it('lowercases and trims the email', async () => {
      const c = await svc.create({
        customer_id: customer.id,
        name: 'A',
        email: '  ALICE@A.COM  ',
      });
      expect(c.email).toBe('alice@a.com');
    });

    it('rejects empty name', async () => {
      await expect(
        svc.create({ customer_id: customer.id, name: '   ', email: 'a@a.com' }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects invalid email format', async () => {
      for (const bad of ['no-at', 'no-dot@local', 'a b@c.com']) {
        await expect(
          svc.create({ customer_id: customer.id, name: 'X', email: bad }),
        ).rejects.toThrow(ValidationError);
      }
    });

    it('rejects when customer does not exist', async () => {
      await expect(
        svc.create({ customer_id: 999, name: 'X', email: 'x@x.com' }),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects duplicate email (UNIQUE)', async () => {
      await svc.create({
        customer_id: customer.id,
        name: 'A',
        email: 'a@a.com',
      });
      await expect(
        svc.create({ customer_id: customer.id, name: 'B', email: 'a@a.com' }),
      ).rejects.toThrow(ConflictError);
    });

    it('handles is_primary boolean', async () => {
      const c = await svc.create({
        customer_id: customer.id,
        name: 'Boss',
        email: 'boss@a.com',
        is_primary: true,
      });
      expect(c.is_primary).toBe(true);
    });
  });

  describe('update', () => {
    it('updates only provided fields', async () => {
      const c = await svc.create({
        customer_id: customer.id,
        name: 'A',
        email: 'a@a.com',
        role: 'eng',
      });
      const u = await svc.update(c.id, { role: 'mgr' });
      expect(u.role).toBe('mgr');
      expect(u.name).toBe('A');
      expect(u.email).toBe('a@a.com');
    });

    it('throws ConflictError when changing to another existing email', async () => {
      await svc.create({
        customer_id: customer.id,
        name: 'A',
        email: 'a@a.com',
      });
      const b = await svc.create({
        customer_id: customer.id,
        name: 'B',
        email: 'b@a.com',
      });
      await expect(svc.update(b.id, { email: 'a@a.com' })).rejects.toThrow(
        ConflictError,
      );
    });

    it('rejects invalid email on update', async () => {
      const c = await svc.create({
        customer_id: customer.id,
        name: 'A',
        email: 'a@a.com',
      });
      await expect(svc.update(c.id, { email: 'bad' })).rejects.toThrow(
        ValidationError,
      );
    });

    it('throws NotFoundError for missing id', async () => {
      await expect(svc.update(999, { name: 'x' })).rejects.toThrow(
        NotFoundError,
      );
    });

    it('can toggle is_primary', async () => {
      const c = await svc.create({
        customer_id: customer.id,
        name: 'A',
        email: 'a@a.com',
      });
      const u = await svc.update(c.id, { is_primary: true });
      expect(u.is_primary).toBe(true);
    });
  });

  describe('delete', () => {
    it('removes the contact', async () => {
      const c = await svc.create({
        customer_id: customer.id,
        name: 'A',
        email: 'a@a.com',
      });
      await svc.delete(c.id);
      expect(await svc.get(c.id)).toBeNull();
    });

    it('throws NotFoundError for missing id', async () => {
      await expect(svc.delete(999)).rejects.toThrow(NotFoundError);
    });
  });
});

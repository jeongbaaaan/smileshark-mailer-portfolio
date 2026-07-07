import { describe, it, expect, beforeEach } from 'vitest';
import { HistoryService } from '@server/services/HistoryService';
import { CustomerService } from '@server/services/CustomerService';
import { ContactService } from '@server/services/ContactService';
import { ValidationError } from '@server/errors';
import { createTestDb } from '../helpers/db';
import type { Db } from '@server/infra/db';

describe('HistoryService', () => {
  let db: Db;
  let svc: HistoryService;
  let customers: CustomerService;
  let contacts: ContactService;

  beforeEach(async () => {
    db = await createTestDb();
    svc = new HistoryService(db);
    customers = new CustomerService(db);
    contacts = new ContactService(db);
  });

  it('records a manual send with status sent', async () => {
    const entry = await svc.create({
      to_email: 'cold@newco.com',
      to_name: '홍길동',
      subject_rendered: '[스마일샤크] 제안',
    });
    expect(entry.id).toBeGreaterThan(0);
    expect(entry.status).toBe('sent');
    expect(entry.to_email).toBe('cold@newco.com');
    expect(entry.sent_at).toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('requires to_email and subject_rendered', async () => {
    await expect(
      svc.create({ to_email: '  ', subject_rendered: 's' }),
    ).rejects.toThrow(ValidationError);
    await expect(
      svc.create({ to_email: 'a@b.com', subject_rendered: '' }),
    ).rejects.toThrow(ValidationError);
  });

  it('matches to_email to an existing contact (cold email → known 담당자)', async () => {
    const customer = await customers.create({ company_name: '메가존' });
    const contact = await contacts.create({
      customer_id: customer.id,
      name: '이지인',
      email: 'jiin@megazone.com',
    });

    const entry = await svc.create({
      to_email: 'jiin@megazone.com',
      subject_rendered: '제목',
    });

    expect(entry.contact_id).toBe(contact.id);
    expect(entry.customer_id).toBe(customer.id);
    expect(entry.contact_name).toBe('이지인');
    expect(entry.company_name).toBe('메가존');
  });

  it('leaves contact/customer null for an unknown cold email', async () => {
    const entry = await svc.create({
      to_email: 'stranger@nowhere.com',
      subject_rendered: '제목',
    });
    expect(entry.contact_id).toBeNull();
    expect(entry.customer_id).toBeNull();
    expect(entry.contact_name).toBeNull();
  });

  it('honors an explicit contact_id without email lookup', async () => {
    const customer = await customers.create({ company_name: '회사' });
    const contact = await contacts.create({
      customer_id: customer.id,
      name: '김철수',
      email: 'cs@company.com',
    });
    const entry = await svc.create({
      to_email: 'typed-different@x.com',
      contact_id: contact.id,
      subject_rendered: '제목',
    });
    expect(entry.contact_id).toBe(contact.id);
  });

  it('lists entries most-recent first', async () => {
    await svc.create({ to_email: 'a@x.com', subject_rendered: '첫번째' });
    await svc.create({ to_email: 'b@x.com', subject_rendered: '두번째' });
    const list = await svc.list();
    expect(list.length).toBe(2);
    expect(list[0]!.id).toBeGreaterThan(list[1]!.id);
  });
});

import type { Db } from '@server/infra/db';
import {
  PIPELINE_STAGES,
  type Customer,
  type CustomerWithContacts,
  type CreateCustomerInput,
  type UpdateCustomerInput,
  type PipelineStage,
} from '@shared/types';
import { NotFoundError, ValidationError } from '@server/errors';
import { rowToContact, trimmedOrNull, type ContactRow } from '@server/utils';

/** null/빈값 → null(콜드). 그 외엔 enum 검증. */
function resolveStage(value: string | null | undefined): PipelineStage | null {
  const trimmed = trimmedOrNull(value ?? null);
  if (trimmed === null) return null;
  if (!(PIPELINE_STAGES as readonly string[]).includes(trimmed)) {
    throw new ValidationError(`unknown pipeline stage: ${trimmed}`);
  }
  return trimmed as PipelineStage;
}

export class CustomerService {
  constructor(private db: Db) {}

  async list(): Promise<Customer[]> {
    return this.db.query<Customer>(
      `SELECT * FROM customer ORDER BY LOWER(company_name) ASC, id ASC`,
    );
  }

  async get(id: number): Promise<Customer | null> {
    return (
      (await this.db.queryOne<Customer>(
        'SELECT * FROM customer WHERE id = @id',
        { id },
      )) ?? null
    );
  }

  async getWithContacts(id: number): Promise<CustomerWithContacts | null> {
    const customer = await this.get(id);
    if (!customer) return null;

    const rows = await this.db.query<ContactRow>(
      `SELECT * FROM contact
       WHERE customer_id = @customer_id
       ORDER BY is_primary DESC, LOWER(name) ASC, id ASC`,
      { customer_id: id },
    );
    return { ...customer, contacts: rows.map(rowToContact) };
  }

  async create(input: CreateCustomerInput): Promise<Customer> {
    const company_name = input.company_name?.trim() ?? '';
    if (company_name.length === 0) {
      throw new ValidationError('company_name is required');
    }

    const row = await this.db.queryOne<{ id: number }>(
      `INSERT INTO customer(company_name, domain, aws_account_id, notes)
       VALUES (@company_name, @domain, @aws_account_id, @notes)
       RETURNING id`,
      {
        company_name,
        domain: trimmedOrNull(input.domain),
        aws_account_id: trimmedOrNull(input.aws_account_id),
        notes: trimmedOrNull(input.notes),
      },
    );
    return (await this.get(row!.id))!;
  }

  async update(id: number, patch: UpdateCustomerInput): Promise<Customer> {
    const existing = await this.get(id);
    if (!existing) throw new NotFoundError(`Customer ${id} not found`);

    const merged = {
      company_name:
        patch.company_name !== undefined
          ? patch.company_name.trim()
          : existing.company_name,
      domain:
        patch.domain !== undefined
          ? trimmedOrNull(patch.domain)
          : existing.domain,
      aws_account_id:
        patch.aws_account_id !== undefined
          ? trimmedOrNull(patch.aws_account_id)
          : existing.aws_account_id,
      notes:
        patch.notes !== undefined ? trimmedOrNull(patch.notes) : existing.notes,
      stage:
        patch.stage !== undefined ? resolveStage(patch.stage) : existing.stage,
      next_action:
        patch.next_action !== undefined
          ? trimmedOrNull(patch.next_action)
          : existing.next_action,
      next_action_date:
        patch.next_action_date !== undefined
          ? trimmedOrNull(patch.next_action_date)
          : existing.next_action_date,
    };

    if (merged.company_name.length === 0) {
      throw new ValidationError('company_name cannot be empty');
    }

    await this.db.execute(
      `UPDATE customer
       SET company_name     = @company_name,
           domain           = @domain,
           aws_account_id   = @aws_account_id,
           notes            = @notes,
           stage            = @stage,
           next_action      = @next_action,
           next_action_date = @next_action_date,
           updated_at       = now()
       WHERE id = @id`,
      { ...merged, id },
    );

    return (await this.get(id))!;
  }

  async delete(id: number): Promise<void> {
    const changes = await this.db.execute(
      'DELETE FROM customer WHERE id = @id',
      { id },
    );
    if (changes === 0) throw new NotFoundError(`Customer ${id} not found`);
  }
}

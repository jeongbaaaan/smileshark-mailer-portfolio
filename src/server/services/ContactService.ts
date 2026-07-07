import type { Db } from '@server/infra/db';
import type {
  Contact,
  CreateContactInput,
  UpdateContactInput,
} from '@shared/types';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@server/errors';
import { rowToContact, trimmedOrNull, type ContactRow } from '@server/utils';

// 매우 단순한 이메일 형식 검증. RFC 완전 준수는 과잉.
// CHECK 제약(`LIKE '%@%'`)과 더불어 서비스에서 한 번 더 검증해 사용자에게 친절한 에러를 준다.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Postgres unique_violation. */
function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === '23505'
  );
}

export class ContactService {
  constructor(private db: Db) {}

  async get(id: number): Promise<Contact | null> {
    const row = await this.db.queryOne<ContactRow>(
      'SELECT * FROM contact WHERE id = @id',
      { id },
    );
    return row ? rowToContact(row) : null;
  }

  async create(input: CreateContactInput): Promise<Contact> {
    const name = input.name?.trim() ?? '';
    const email = input.email?.trim().toLowerCase() ?? '';

    if (name.length === 0) {
      throw new ValidationError('name is required');
    }
    if (!EMAIL_PATTERN.test(email)) {
      throw new ValidationError('email format is invalid');
    }

    const customerExists = await this.db.queryOne(
      'SELECT 1 AS x FROM customer WHERE id = @id',
      { id: input.customer_id },
    );
    if (!customerExists) {
      throw new NotFoundError(`Customer ${input.customer_id} not found`);
    }

    try {
      const row = await this.db.queryOne<{ id: number }>(
        `INSERT INTO contact(customer_id, name, email, role, phone, is_primary)
         VALUES (@customer_id, @name, @email, @role, @phone, @is_primary)
         RETURNING id`,
        {
          customer_id: input.customer_id,
          name,
          email,
          role: trimmedOrNull(input.role),
          phone: trimmedOrNull(input.phone),
          is_primary: Boolean(input.is_primary),
        },
      );
      return (await this.get(row!.id))!;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError(`Email ${email} is already in use`);
      }
      throw err;
    }
  }

  async update(id: number, patch: UpdateContactInput): Promise<Contact> {
    const existing = await this.get(id);
    if (!existing) throw new NotFoundError(`Contact ${id} not found`);

    const nextName =
      patch.name !== undefined ? patch.name.trim() : existing.name;
    const nextEmail =
      patch.email !== undefined
        ? patch.email.trim().toLowerCase()
        : existing.email;

    if (nextName.length === 0) {
      throw new ValidationError('name cannot be empty');
    }
    if (!EMAIL_PATTERN.test(nextEmail)) {
      throw new ValidationError('email format is invalid');
    }

    const merged = {
      name: nextName,
      email: nextEmail,
      role:
        patch.role !== undefined ? trimmedOrNull(patch.role) : existing.role,
      phone:
        patch.phone !== undefined ? trimmedOrNull(patch.phone) : existing.phone,
      is_primary:
        patch.is_primary !== undefined
          ? Boolean(patch.is_primary)
          : existing.is_primary,
    };

    try {
      await this.db.execute(
        `UPDATE contact
         SET name       = @name,
             email      = @email,
             role       = @role,
             phone      = @phone,
             is_primary = @is_primary,
             updated_at = now()
         WHERE id = @id`,
        { ...merged, id },
      );
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError(`Email ${merged.email} is already in use`);
      }
      throw err;
    }

    return (await this.get(id))!;
  }

  async delete(id: number): Promise<void> {
    const changes = await this.db.execute(
      'DELETE FROM contact WHERE id = @id',
      { id },
    );
    if (changes === 0) {
      throw new NotFoundError(`Contact ${id} not found`);
    }
  }
}

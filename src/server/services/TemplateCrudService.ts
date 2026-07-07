import type { Db } from '@server/infra/db';
import {
  TEMPLATE_CATEGORIES,
  type Template,
  type TemplateSummary,
  type TemplateVariable,
  type TemplateCategory,
  type CreateTemplateInput,
  type UpdateTemplateInput,
} from '@shared/types';
import { NotFoundError, ValidationError } from '@server/errors';

interface TemplateRow {
  id: number;
  name: string;
  subject_template: string;
  body_html_template: string;
  category: string;
  variables_schema: string;
  created_at: string;
  updated_at: string;
}

const DEFAULT_CATEGORY: TemplateCategory = '기타';

function isCategory(value: string): value is TemplateCategory {
  return (TEMPLATE_CATEGORIES as readonly string[]).includes(value);
}

function resolveCategory(input?: string): TemplateCategory {
  if (input === undefined) return DEFAULT_CATEGORY;
  if (!isCategory(input)) {
    throw new ValidationError(`unknown category: ${input}`);
  }
  return input;
}

function parseVariables(json: string): TemplateVariable[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as TemplateVariable[]) : [];
  } catch {
    return [];
  }
}

function rowToSummary(row: TemplateRow): TemplateSummary {
  return {
    id: row.id,
    name: row.name,
    subject_template: row.subject_template,
    category: isCategory(row.category) ? row.category : DEFAULT_CATEGORY,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function rowToTemplate(row: TemplateRow): Template {
  return {
    ...rowToSummary(row),
    body_html_template: row.body_html_template,
    variables_schema: parseVariables(row.variables_schema),
  };
}

export class TemplateCrudService {
  constructor(private db: Db) {}

  async list(): Promise<TemplateSummary[]> {
    const rows = await this.db.query<TemplateRow>(
      `SELECT id, name, subject_template, category, created_at, updated_at
       FROM template
       ORDER BY LOWER(name) ASC, id ASC`,
    );
    return rows.map(rowToSummary);
  }

  async get(id: number): Promise<Template | null> {
    const row = await this.db.queryOne<TemplateRow>(
      `SELECT * FROM template WHERE id = @id`,
      { id },
    );
    return row ? rowToTemplate(row) : null;
  }

  async create(input: CreateTemplateInput): Promise<Template> {
    const name = input.name?.trim() ?? '';
    if (name.length === 0) throw new ValidationError('name is required');

    const subject = input.subject_template?.trim() ?? '';
    if (subject.length === 0)
      throw new ValidationError('subject_template is required');

    const category = resolveCategory(input.category);

    const row = await this.db.queryOne<{ id: number }>(
      `INSERT INTO template
         (name, subject_template, body_html_template, category, variables_schema)
       VALUES
         (@name, @subject_template, @body_html_template, @category, @variables_schema)
       RETURNING id`,
      {
        name,
        subject_template: subject,
        body_html_template: input.body_html_template ?? '',
        category,
        variables_schema: JSON.stringify(input.variables_schema ?? []),
      },
    );

    return (await this.get(row!.id))!;
  }

  async update(id: number, patch: UpdateTemplateInput): Promise<Template> {
    const existing = await this.get(id);
    if (!existing) throw new NotFoundError(`Template ${id} not found`);

    const name = patch.name !== undefined ? patch.name.trim() : existing.name;
    if (name.length === 0) throw new ValidationError('name cannot be empty');

    const subject =
      patch.subject_template !== undefined
        ? patch.subject_template.trim()
        : existing.subject_template;
    if (subject.length === 0)
      throw new ValidationError('subject_template cannot be empty');

    const body =
      patch.body_html_template !== undefined
        ? patch.body_html_template
        : existing.body_html_template;

    const category =
      patch.category !== undefined
        ? resolveCategory(patch.category)
        : existing.category;

    const variables =
      patch.variables_schema !== undefined
        ? patch.variables_schema
        : existing.variables_schema;

    await this.db.execute(
      `UPDATE template
       SET name               = @name,
           subject_template   = @subject_template,
           body_html_template = @body_html_template,
           category           = @category,
           variables_schema   = @variables_schema,
           updated_at         = now()
       WHERE id = @id`,
      {
        name,
        subject_template: subject,
        body_html_template: body,
        category,
        variables_schema: JSON.stringify(variables),
        id,
      },
    );

    return (await this.get(id))!;
  }

  async delete(id: number): Promise<void> {
    const changes = await this.db.execute(
      'DELETE FROM template WHERE id = @id',
      { id },
    );
    if (changes === 0) throw new NotFoundError(`Template ${id} not found`);
  }
}

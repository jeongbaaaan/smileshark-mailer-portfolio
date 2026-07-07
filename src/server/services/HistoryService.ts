import type { Db } from '@server/infra/db';
import type {
  CreateHistoryInput,
  SendHistoryEntry,
  SendStatus,
} from '@shared/types';
import { ValidationError } from '@server/errors';

interface HistoryRow {
  id: number;
  template_id: number | null;
  customer_id: number | null;
  contact_id: number | null;
  subject_rendered: string;
  to_email: string | null;
  to_name: string | null;
  cc_emails: string;
  status: string;
  sent_at: string;
  company_name: string | null;
  contact_name: string | null;
  template_name: string | null;
}

const SELECT = `
  SELECT h.id, h.template_id, h.customer_id, h.contact_id, h.subject_rendered,
         h.to_email, h.to_name, h.cc_emails, h.status, h.sent_at,
         c.company_name        AS company_name,
         ct.name               AS contact_name,
         t.name                AS template_name
  FROM send_history h
  LEFT JOIN customer c  ON c.id  = h.customer_id
  LEFT JOIN contact  ct ON ct.id = h.contact_id
  LEFT JOIN template t  ON t.id  = h.template_id
`;

function parseCc(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}

function rowToEntry(row: HistoryRow): SendHistoryEntry {
  return {
    id: row.id,
    template_id: row.template_id,
    template_name: row.template_name,
    customer_id: row.customer_id,
    company_name: row.company_name,
    contact_id: row.contact_id,
    contact_name: row.contact_name,
    to_email: row.to_email,
    to_name: row.to_name,
    subject_rendered: row.subject_rendered,
    cc_emails: parseCc(row.cc_emails),
    status: row.status as SendStatus,
    sent_at: row.sent_at,
  };
}

export class HistoryService {
  constructor(private db: Db) {}

  /**
   * 발송 이력 기록. status='sent' 고정(수동 표시). contact_id가 없으면 to_email로
   * 기존 담당자를 조회해 자동 매칭한다(콜드메일 대응).
   */
  async create(input: CreateHistoryInput): Promise<SendHistoryEntry> {
    const toEmail = input.to_email?.trim() ?? '';
    if (toEmail.length === 0) throw new ValidationError('to_email is required');

    const subject = input.subject_rendered?.trim() ?? '';
    if (subject.length === 0)
      throw new ValidationError('subject_rendered is required');

    let contactId = input.contact_id ?? null;
    let customerId = input.customer_id ?? null;

    if (contactId === null) {
      const match = await this.db.queryOne<{ id: number; customer_id: number }>(
        'SELECT id, customer_id FROM contact WHERE email = @email',
        { email: toEmail },
      );
      if (match) {
        contactId = match.id;
        if (customerId === null) customerId = match.customer_id;
      }
    }

    const row = await this.db.queryOne<{ id: number }>(
      `INSERT INTO send_history
         (customer_id, contact_id, template_id, subject_rendered,
          to_email, to_name, cc_emails, status)
       VALUES
         (@customer_id, @contact_id, @template_id, @subject_rendered,
          @to_email, @to_name, @cc_emails, 'sent')
       RETURNING id`,
      {
        customer_id: customerId,
        contact_id: contactId,
        template_id: input.template_id ?? null,
        subject_rendered: subject,
        to_email: toEmail,
        to_name: input.to_name ?? null,
        cc_emails: JSON.stringify(input.cc_emails ?? []),
      },
    );

    return (await this.getById(row!.id))!;
  }

  async getById(id: number): Promise<SendHistoryEntry | null> {
    const row = await this.db.queryOne<HistoryRow>(`${SELECT} WHERE h.id = @id`, {
      id,
    });
    return row ? rowToEntry(row) : null;
  }

  async list(): Promise<SendHistoryEntry[]> {
    const rows = await this.db.query<HistoryRow>(
      `${SELECT} ORDER BY h.sent_at DESC, h.id DESC`,
    );
    return rows.map(rowToEntry);
  }
}

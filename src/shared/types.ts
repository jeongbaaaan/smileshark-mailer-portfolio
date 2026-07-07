/**
 * 도메인 타입. 서버/클라이언트가 공유한다.
 *
 * 규칙:
 * - DB의 0/1 정수는 서비스 계층에서 boolean으로 변환해 노출한다.
 * - DATETIME은 ISO 8601 문자열로 직렬화.
 * - nullable 필드는 `string | null` 형태로 명시 (`undefined` 사용 금지 — JSON 왕복 시 손실).
 */

/**
 * 파이프라인 단계 (ADR-0014). null = 파이프라인 밖(콜드).
 * 초도미팅 성사 시 stage를 부여해 파이프라인으로 승격한다.
 */
export const PIPELINE_STAGES = [
  '초도미팅',
  '제안',
  '계약',
  '온보딩',
  '운영',
  '보류',
  '실주',
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export interface Customer {
  id: number;
  company_name: string;
  domain: string | null;
  aws_account_id: string | null;
  notes: string | null;
  /** 파이프라인 단계. null이면 콜드(보드 미표시). */
  stage: PipelineStage | null;
  next_action: string | null;
  /** 'YYYY-MM-DD' 또는 null. */
  next_action_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface Contact {
  id: number;
  customer_id: number;
  name: string;
  email: string;
  role: string | null;
  phone: string | null;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
}

export interface CustomerWithContacts extends Customer {
  contacts: Contact[];
}

export interface CreateCustomerInput {
  company_name: string;
  domain?: string | null;
  aws_account_id?: string | null;
  notes?: string | null;
}

export interface UpdateCustomerInput {
  company_name?: string;
  domain?: string | null;
  aws_account_id?: string | null;
  notes?: string | null;
  stage?: PipelineStage | null;
  next_action?: string | null;
  next_action_date?: string | null;
}

export interface CreateContactInput {
  customer_id: number;
  name: string;
  email: string;
  role?: string | null;
  phone?: string | null;
  is_primary?: boolean;
}

export interface UpdateContactInput {
  name?: string;
  email?: string;
  role?: string | null;
  phone?: string | null;
  is_primary?: boolean;
}

/**
 * Auth status presented to the renderer. Tokens themselves are never sent
 * to the client — only the metadata needed to render the UI.
 */
export interface AuthStatus {
  connected: boolean;
  email?: string;
  scopes?: string[];
  /** ms epoch the access token expires at. Renderer can warn before expiry. */
  expiresAt?: number;
}

export interface AuthStartResponse {
  /** URL the renderer should open in a new tab/window. */
  authUrl: string;
}

// ── Templates ────────────────────────────────────────────────────────────────

/**
 * 템플릿 생애주기 단계 (ADR-0013). 목록을 이 카테고리로 그룹핑한다.
 * 고객별 파이프라인 추적은 하지 않음 — 단순 분류 라벨.
 */
export const TEMPLATE_CATEGORIES = [
  '첫접촉',
  '미팅후속',
  '제안',
  '계약',
  '온보딩',
  '운영',
  '최적화',
  '갱신',
  '공지',
  '기타',
] as const;

export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export type TemplateVariableType = 'text';

/** 템플릿이 요구하는 변수 하나의 선언. `body`/`subject`의 `{{key}}`와 매칭된다. */
export interface TemplateVariable {
  key: string;
  label: string;
  required: boolean;
  type: TemplateVariableType;
}

/** List view — body_html_template omitted for bandwidth. */
export interface TemplateSummary {
  id: number;
  name: string;
  subject_template: string;
  category: TemplateCategory;
  created_at: string;
  updated_at: string;
}

/** Full record including the TipTap HTML body + declared variables. */
export interface Template extends TemplateSummary {
  body_html_template: string;
  variables_schema: TemplateVariable[];
}

export interface CreateTemplateInput {
  name: string;
  subject_template: string;
  body_html_template?: string;
  category?: TemplateCategory;
  variables_schema?: TemplateVariable[];
}

export interface UpdateTemplateInput {
  name?: string;
  subject_template?: string;
  body_html_template?: string;
  category?: TemplateCategory;
  variables_schema?: TemplateVariable[];
}

// ── Send history (수동 "보냄 표시" — ADR-0011) ─────────────────────────────────

export type SendStatus = 'sent' | 'failed' | 'retrying';

/** 확장의 "보냄 표시"가 보내는 입력. 앱은 발송 주체가 아니므로 메타데이터만. */
export interface CreateHistoryInput {
  template_id?: number | null;
  customer_id?: number | null;
  contact_id?: number | null;
  /** 실제 수신자 이메일. 콜드메일은 DB에 없을 수 있어 직접 저장. */
  to_email: string;
  to_name?: string | null;
  subject_rendered: string;
  cc_emails?: string[];
}

/** 조회용 이력 항목 — 표시용 이름(고객사·담당자·템플릿)을 조인해 포함. */
export interface SendHistoryEntry {
  id: number;
  template_id: number | null;
  template_name: string | null;
  customer_id: number | null;
  company_name: string | null;
  contact_id: number | null;
  contact_name: string | null;
  to_email: string | null;
  to_name: string | null;
  subject_rendered: string;
  cc_emails: string[];
  status: SendStatus;
  sent_at: string;
}

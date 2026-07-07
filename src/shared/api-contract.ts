/**
 * ApiClient — 환경(Web fetch / Electron IPC) 분리의 단일 경계.
 *
 * 렌더러는 이 인터페이스에만 의존한다.
 * - 개발 모드: HttpApiClient (fetch 기반, Fastify 백엔드 호출)
 * - 배포 모드(Slice 8 이후): IpcApiClient (window.api 기반)
 */

import type {
  Customer,
  CustomerWithContacts,
  Contact,
  CreateCustomerInput,
  UpdateCustomerInput,
  CreateContactInput,
  UpdateContactInput,
  AuthStatus,
  AuthStartResponse,
  Template,
  TemplateSummary,
  CreateTemplateInput,
  UpdateTemplateInput,
  SendHistoryEntry,
  CreateHistoryInput,
} from './types';

export interface HealthResponse {
  ok: boolean;
  ts: string;
}

export interface HealthApi {
  check: () => Promise<HealthResponse>;
}

export interface CustomerApi {
  list: () => Promise<Customer[]>;
  get: (id: number) => Promise<CustomerWithContacts | null>;
  create: (input: CreateCustomerInput) => Promise<Customer>;
  update: (id: number, patch: UpdateCustomerInput) => Promise<Customer>;
  delete: (id: number) => Promise<void>;
}

export interface ContactApi {
  create: (input: CreateContactInput) => Promise<Contact>;
  update: (id: number, patch: UpdateContactInput) => Promise<Contact>;
  delete: (id: number) => Promise<void>;
}

export interface AuthApi {
  /** Begin OAuth flow. Returns a Google consent URL for the renderer to open. */
  start: () => Promise<AuthStartResponse>;
  /** Read current connection state. */
  status: () => Promise<AuthStatus>;
  /** Delete the stored token. */
  disconnect: () => Promise<void>;
}

export interface TemplateApi {
  /** Returns summaries (no body_html_template). */
  list: () => Promise<TemplateSummary[]>;
  /** Returns full template including body_html_template. */
  get: (id: number) => Promise<Template | null>;
  create: (input: CreateTemplateInput) => Promise<Template>;
  update: (id: number, patch: UpdateTemplateInput) => Promise<Template>;
  delete: (id: number) => Promise<void>;
}

export interface HistoryApi {
  list: () => Promise<SendHistoryEntry[]>;
  log: (input: CreateHistoryInput) => Promise<SendHistoryEntry>;
}

export interface ApiClient {
  health: HealthApi;
  customers: CustomerApi;
  contacts: ContactApi;
  auth: AuthApi;
  templates: TemplateApi;
  history: HistoryApi;
}

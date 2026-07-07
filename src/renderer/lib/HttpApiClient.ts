import type {
  ApiClient,
  HealthResponse,
} from '@shared/api-contract';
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
} from '@shared/types';

/**
 * Vite dev 환경에서 fetch로 Fastify 백엔드 호출.
 * 경로는 `/api/*`. Vite 서버가 :3000으로 프록시 (vite.config.ts).
 */
export class HttpApiClient implements ApiClient {
  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const init: RequestInit = {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    };
    const res = await fetch(`/api${path}`, init);
    if (res.status === 204) {
      return undefined as T;
    }
    const text = await res.text();
    const parsed = text.length > 0 ? JSON.parse(text) : null;
    if (!res.ok) {
      const message =
        parsed && typeof parsed === 'object' && 'message' in parsed
          ? String(parsed.message)
          : `HTTP ${res.status}`;
      throw new ApiError(message, res.status);
    }
    return parsed as T;
  }

  health = {
    check: (): Promise<HealthResponse> => this.request('GET', '/health'),
  };

  customers = {
    list: (): Promise<Customer[]> => this.request('GET', '/customers'),
    get: (id: number): Promise<CustomerWithContacts | null> =>
      this.request('GET', `/customers/${id}`),
    create: (input: CreateCustomerInput): Promise<Customer> =>
      this.request('POST', '/customers', input),
    update: (id: number, patch: UpdateCustomerInput): Promise<Customer> =>
      this.request('PUT', `/customers/${id}`, patch),
    delete: (id: number): Promise<void> =>
      this.request('DELETE', `/customers/${id}`),
  };

  contacts = {
    create: (input: CreateContactInput): Promise<Contact> => {
      // 라우트 위치: POST /customers/:customer_id/contacts (REST 자연스러움)
      const { customer_id, ...rest } = input;
      return this.request('POST', `/customers/${customer_id}/contacts`, rest);
    },
    update: (id: number, patch: UpdateContactInput): Promise<Contact> =>
      this.request('PUT', `/contacts/${id}`, patch),
    delete: (id: number): Promise<void> =>
      this.request('DELETE', `/contacts/${id}`),
  };

  auth = {
    start: (): Promise<AuthStartResponse> =>
      this.request('POST', '/auth/google/start'),
    status: (): Promise<AuthStatus> => this.request('GET', '/auth/google/status'),
    disconnect: (): Promise<void> => this.request('POST', '/auth/google/disconnect'),
  };

  templates = {
    list: (): Promise<TemplateSummary[]> => this.request('GET', '/templates'),
    get: (id: number): Promise<Template | null> =>
      this.request('GET', `/templates/${id}`),
    create: (input: CreateTemplateInput): Promise<Template> =>
      this.request('POST', '/templates', input),
    update: (id: number, patch: UpdateTemplateInput): Promise<Template> =>
      this.request('PUT', `/templates/${id}`, patch),
    delete: (id: number): Promise<void> =>
      this.request('DELETE', `/templates/${id}`),
  };

  history = {
    list: (): Promise<SendHistoryEntry[]> => this.request('GET', '/history'),
    log: (input: CreateHistoryInput): Promise<SendHistoryEntry> =>
      this.request('POST', '/history', input),
  };
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

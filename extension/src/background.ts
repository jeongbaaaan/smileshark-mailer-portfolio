/**
 * Background service worker (MV3).
 *
 * content script가 `https://mail.google.com` origin에서 직접 localhost API를
 * fetch하면 CORS에 막힌다. SW는 host_permissions(localhost) 하에 특권 fetch가
 * 가능하므로, content script의 API 요청(GET/POST)을 대리 수행한다(ADR-0012).
 */

const API_BASE = 'http://localhost:3000';

interface ApiMessage {
  type: 'ssm:api';
  method: string;
  path: string;
  body?: unknown;
}

interface ApiResult {
  ok: boolean;
  data?: unknown;
  error?: string;
}

function isApiMessage(value: unknown): value is ApiMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'ssm:api' &&
    typeof (value as { path?: unknown }).path === 'string' &&
    typeof (value as { method?: unknown }).method === 'string'
  );
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isApiMessage(message)) return false;

  const hasBody = message.body !== undefined;
  fetch(API_BASE + message.path, {
    method: message.method,
    headers: hasBody ? { 'Content-Type': 'application/json' } : {},
    body: hasBody ? JSON.stringify(message.body) : undefined,
  })
    .then(async (res): Promise<ApiResult> => {
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const text = await res.text();
      return { ok: true, data: text.length > 0 ? JSON.parse(text) : null };
    })
    .catch(
      (err: unknown): ApiResult => ({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      }),
    )
    .then(sendResponse);

  return true; // 비동기 응답 — 채널 유지
});

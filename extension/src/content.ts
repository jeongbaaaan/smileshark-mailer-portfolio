/**
 * Content script — Gmail 페이지에 SmileShark 패널을 주입한다(ADR-0012).
 *
 * 흐름: 템플릿·고객·담당자 선택(또는 콜드메일 이메일 직접 입력) → 변수 입력 →
 * 미리보기 → 작성창 채우기(제목·본문 주입, 서명 보존) → Gmail에서 발송 →
 * "보냄 표시"로 이력 기록(ADR-0011: 앱은 발송 안 함, 수동 기록).
 *
 * 데이터 요청은 background SW에 위임(CORS 회피 — background.ts).
 */

import {
  TEMPLATE_CATEGORIES,
  type TemplateSummary,
  type Template,
  type Customer,
  type CustomerWithContacts,
  type Contact,
} from '../../src/shared/types';
import { renderEmail, extractVariableKeys } from '../../src/shared/templating';

interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

const PANEL_ID = 'ssm-panel';
const LAUNCHER_ID = 'ssm-launcher';

const state: {
  templates: TemplateSummary[];
  customers: Customer[];
  template: Template | null;
  customer: CustomerWithContacts | null;
  contact: Contact | null;
  toEmail: string; // 받는사람 이메일 (담당자 선택 시 자동, 콜드메일은 직접)
  values: Record<string, string>;
} = {
  templates: [],
  customers: [],
  template: null,
  customer: null,
  contact: null,
  toEmail: '',
  values: {},
};

// ── API (via background SW) ───────────────────────────────────────────────────

function apiRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      { type: 'ssm:api', method, path, body },
      (res: ApiResult<T> | undefined) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!res?.ok || res.data === undefined) {
          reject(new Error(res?.error ?? 'unknown error'));
          return;
        }
        resolve(res.data);
      },
    );
  });
}

const apiGet = <T>(path: string): Promise<T> => apiRequest<T>('GET', path);
const apiPost = <T>(path: string, body: unknown): Promise<T> =>
  apiRequest<T>('POST', path, body);

// ── DOM helpers ────────────────────────────────────────────────────────────────

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts: { class?: string; text?: string } = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (opts.class) node.className = opts.class;
  if (opts.text !== undefined) node.textContent = opts.text;
  return node;
}

function setStatus(text: string, isError = false): void {
  const status = document.querySelector<HTMLElement>(`#${PANEL_ID} .ssm-status`);
  if (!status) return;
  status.className = isError ? 'ssm-status err' : 'ssm-status';
  status.textContent = text;
}

/** 템플릿이 요구하는 변수 키(제목+본문에서 추출) + 라벨. */
function neededVariables(t: Template): { key: string; label: string }[] {
  const keys = extractVariableKeys(`${t.subject_template}\n${t.body_html_template}`);
  const labels = new Map(t.variables_schema.map((v) => [v.key, v.label]));
  return keys.map((key) => ({ key, label: labels.get(key) ?? key }));
}

/** 실제 수신자(이력·매칭용). 직접 입력 우선, 없으면 담당자 이메일. */
function effectiveTo(): { email: string; name: string } {
  return {
    email: state.toEmail.trim() || state.contact?.email || '',
    name: (state.values['담당자명'] ?? '').trim() || state.contact?.name || '',
  };
}

// ── Gmail 작성창 주입 ───────────────────────────────────────────────────────────

function setNativeValue(
  input: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  const proto =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function findCompose(): { subject: HTMLInputElement; container: HTMLElement } | null {
  const subjects = document.querySelectorAll<HTMLInputElement>(
    'input[name="subjectbox"]',
  );
  const subject = subjects[subjects.length - 1];
  if (!subject) return null;
  const container =
    subject.closest<HTMLElement>('div[role="dialog"]') ??
    subject.closest<HTMLElement>('form') ??
    document.body;
  return { subject, container };
}

function renderedEmail() {
  if (!state.template) return null;
  return renderEmail({
    subjectTemplate: state.template.subject_template,
    bodyTemplate: state.template.body_html_template,
    values: state.values,
  });
}

/**
 * Gmail의 받는사람 입력 요소를 탐색. 로케일·버전에 따라 마크업이 달라 여러
 * 후보를 순서대로 시도한다. 실패 시 console.debug로 흔적을 남겨, 그래도 안
 * 맞으면 DevTools 콘솔 로그로 정확한 셀렉터를 찾을 단서로 삼는다.
 */
function findRecipientInput(
  container: HTMLElement,
): HTMLInputElement | HTMLTextAreaElement | null {
  const selectors = [
    // 실기기 확인(DevTools) 결과: 이 Gmail 로케일은 "수신자"를 씀 (aria-label="수신자", role="combobox").
    'input[aria-label*="수신자"]',
    'textarea[aria-label*="수신자"]',
    'input[aria-label*="받는사람"]',
    'textarea[aria-label*="받는사람"]',
    'input[aria-label*="To"]',
    'textarea[aria-label*="To"]',
    'input[aria-label*="Recipients"]',
    'textarea[aria-label*="Recipients"]',
    'textarea[name="to"]',
    'input[name="to"]',
    'input.agP.aFw', // 구버전 Gmail 내부 클래스 — 깨질 수 있는 최후 폴백
  ];
  for (const sel of selectors) {
    const found = container.querySelector(sel);
    if (found instanceof HTMLInputElement || found instanceof HTMLTextAreaElement) {
      return found;
    }
  }
  console.debug(
    '[SmileShark] 받는사람 입력창을 찾지 못함. 셀렉터 보정이 필요할 수 있음.',
    container,
  );
  return null;
}

/**
 * 받는사람 필드 best-effort 채움. Gmail의 "받는사람"은 일반 input이 아니라
 * 자동완성 칩(chip) 컴포넌트라 안정성이 100%는 아니다 — 값을 넣고 Gmail이
 * 칩으로 확정 짓게 만드는 구분자 키(쉼표/Enter/Tab)를 순차 디스패치한다.
 * 실패해도 패널 미리보기에 이메일이 항상 표시되므로 수동 입력으로 대체 가능.
 */
function fillRecipient(container: HTMLElement, email: string): boolean {
  const input = findRecipientInput(container);
  if (!input) return false;
  input.focus();
  setNativeValue(input, email);
  for (const key of [',', 'Enter', 'Tab']) {
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key }));
    input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key }));
  }
  console.debug('[SmileShark] 받는사람 입력 시도:', email);
  return true;
}

/**
 * 열려있는 Gmail 작성창이 있으면 즉시 받는사람 반영을 시도한다(패널 입력/선택
 * 즉시 반영 — "작성창 채우기" 버튼을 기다리지 않음). 작성창이 없으면 조용히
 * 넘어간다(나중에 버튼으로도 재시도 가능).
 */
function tryLiveFillRecipient(): void {
  const to = effectiveTo();
  if (!to.email) return;
  const compose = findCompose();
  if (!compose) return;
  const filled = fillRecipient(compose.container, to.email);
  setStatus(
    filled
      ? `받는사람 자동 반영 시도 — Gmail에서 칩으로 바뀌었는지 확인: ${to.email}`
      : `받는사람 입력창을 찾지 못했습니다 — 직접 입력해주세요: ${to.email}`,
    !filled,
  );
}

let recipientFillTimer: ReturnType<typeof setTimeout> | null = null;
/** 타이핑 중 매 키 입력마다 칩 확정 키를 쏘면 미완성 이메일로 칩이 생길 수 있어 디바운스. */
function scheduleLiveFillRecipient(): void {
  if (recipientFillTimer) clearTimeout(recipientFillTimer);
  recipientFillTimer = setTimeout(tryLiveFillRecipient, 500);
}

function injectIntoGmail(): void {
  const rendered = renderedEmail();
  if (!rendered) {
    setStatus('먼저 템플릿을 선택하세요.', true);
    return;
  }
  const compose = findCompose();
  if (!compose) {
    setStatus('Gmail 작성창을 먼저 열어주세요 (새 메일 작성).', true);
    return;
  }

  // 제목 (안정적)
  setNativeValue(compose.subject, rendered.subject);

  // 본문 — Gmail 서명(명함)을 보존하기 위해 innerHTML을 통째로 덮지 않고 최상단에
  // 삽입한다(서명은 본문 하단 별도 노드라 유지됨). 재클릭 시 이전 삽입만 교체.
  const bodies = compose.container.querySelectorAll<HTMLElement>(
    'div[role="textbox"][contenteditable="true"], div[g_editable="true"][contenteditable="true"]',
  );
  const body = bodies[bodies.length - 1];
  if (body) {
    body.querySelector('[data-ssm-body]')?.remove();
    body.insertAdjacentHTML(
      'afterbegin',
      `<div data-ssm-body="1">${rendered.body}</div>`,
    );
    body.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }

  // 받는사람 (best-effort — Gmail 칩 컴포넌트라 100% 보장은 아님)
  const to = effectiveTo();
  const toFilled = to.email ? fillRecipient(compose.container, to.email) : false;

  const notes: string[] = ['제목·본문 채움 (서명 유지)'];
  if (to.email) {
    notes.push(
      toFilled
        ? `받는사람 입력 시도됨 — 칩으로 바뀌었는지 확인: ${to.email}`
        : `받는사람 자동 입력 실패 — 직접 입력: ${to.email}`,
    );
  } else {
    notes.push('받는사람 미지정 — 담당자 선택 또는 직접 입력 필요');
  }

  if (rendered.missing.length > 0) {
    notes.push(`⚠️ 미입력 변수: ${rendered.missing.join(', ')}`);
    setStatus(notes.join(' · '), true);
  } else {
    setStatus(notes.join(' · '));
  }
}

async function recordSent(): Promise<void> {
  const rendered = renderedEmail();
  if (!rendered) {
    setStatus('먼저 템플릿을 선택하세요.', true);
    return;
  }
  const to = effectiveTo();
  if (!to.email) {
    setStatus('받는사람 이메일이 없습니다 — 담당자 선택 또는 직접 입력.', true);
    return;
  }
  try {
    await apiPost('/api/history', {
      template_id: state.template?.id ?? null,
      customer_id: state.customer?.id ?? null,
      contact_id: state.contact?.id ?? null,
      to_email: to.email,
      to_name: to.name || null,
      subject_rendered: rendered.subject,
    });
    setStatus(`보냄 기록 완료 — ${to.email} (웹앱 History에서 확인)`);
  } catch (e) {
    setStatus(`기록 실패: ${e instanceof Error ? e.message : String(e)}`, true);
  }
}

// ── 드래그 (런처·패널을 함께 이동) ──────────────────────────────────────────────

/**
 * handle을 잡고 끌면 members 전체가 같은 delta로 이동한다(런처+패널 함께).
 * 숨겨진(미표시) member는 제외. onClick이 있으면 4px 미만 이동은 클릭으로 간주.
 */
function makeGroupDraggable(
  handle: HTMLElement,
  members: HTMLElement[],
  onClick?: () => void,
): void {
  let start:
    | { x: number; y: number; items: { el: HTMLElement; left: number; top: number }[] }
    | null = null;
  let moved = false;

  handle.addEventListener('mousedown', (e: MouseEvent) => {
    // 패널 헤더의 버튼(새로고침·닫기) 클릭은 드래그가 아니다.
    if (!onClick && (e.target as HTMLElement).closest('button')) return;
    const items = members
      .filter((m) => m.getBoundingClientRect().width > 0)
      .map((m) => {
        const r = m.getBoundingClientRect();
        m.style.right = 'auto';
        m.style.bottom = 'auto';
        m.style.left = `${r.left}px`;
        m.style.top = `${r.top}px`;
        return { el: m, left: r.left, top: r.top };
      });
    start = { x: e.clientX, y: e.clientY, items };
    moved = false;
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e: MouseEvent) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
    for (const it of start.items) {
      it.el.style.left = `${it.left + dx}px`;
      it.el.style.top = `${it.top + dy}px`;
    }
  });

  document.addEventListener('mouseup', () => {
    if (start && !moved && onClick) onClick();
    start = null;
  });
}

// ── 패널 렌더 ────────────────────────────────────────────────────────────────

function rebuildVariables(): void {
  const host = document.querySelector<HTMLElement>(`#${PANEL_ID} .ssm-vars`);
  if (!host) return;
  host.innerHTML = '';
  if (!state.template) return;

  const vars = neededVariables(state.template);
  if (vars.length === 0) return;

  host.appendChild(el('h3', { text: '변수' }));
  for (const { key, label } of vars) {
    const wrap = el('label', { class: 'ssm-field' });
    wrap.appendChild(el('span', { text: label }));
    const input = el('input');
    input.type = 'text';
    input.value = state.values[key] ?? '';
    input.placeholder = key;
    input.addEventListener('input', () => {
      state.values[key] = input.value;
      rebuildPreview();
    });
    wrap.appendChild(input);
    host.appendChild(wrap);
  }
}

function rebuildPreview(): void {
  const host = document.querySelector<HTMLElement>(`#${PANEL_ID} .ssm-preview`);
  if (!host) return;
  host.innerHTML = '';
  const rendered = renderedEmail();
  if (!rendered) return;

  host.appendChild(el('h3', { text: '미리보기' }));
  host.appendChild(el('div', { class: 'ssm-prev-subj', text: rendered.subject }));
  const bodyBox = el('div', { class: 'ssm-prev-body' });
  bodyBox.innerHTML = rendered.body;
  host.appendChild(bodyBox);

  const to = effectiveTo();
  if (to.email) {
    host.appendChild(
      el('div', { class: 'ssm-hint', text: `받는사람: ${to.email}` }),
    );
  }
}

function populateContactSelect(): void {
  const select = document.querySelector<HTMLSelectElement>(
    `#${PANEL_ID} .ssm-contact`,
  );
  if (!select) return;
  select.innerHTML = '';
  const first = el('option', { text: '담당자 선택…' });
  first.value = '';
  select.appendChild(first);
  for (const c of state.customer?.contacts ?? []) {
    const opt = el('option', { text: `${c.name}${c.role ? ` (${c.role})` : ''}` });
    opt.value = String(c.id);
    select.appendChild(opt);
  }
}

function syncToEmailInput(): void {
  const input = document.querySelector<HTMLInputElement>(`#${PANEL_ID} .ssm-toemail`);
  if (input) input.value = state.toEmail;
}

function buildTemplateSelect(): HTMLSelectElement {
  const select = el('select', { class: 'ssm-template' });
  const first = el('option', { text: '템플릿 선택…' });
  first.value = '';
  select.appendChild(first);

  const byCat = new Map<string, TemplateSummary[]>();
  for (const t of state.templates) {
    const arr = byCat.get(t.category) ?? [];
    arr.push(t);
    byCat.set(t.category, arr);
  }
  for (const cat of TEMPLATE_CATEGORIES) {
    const items = byCat.get(cat);
    if (!items || items.length === 0) continue;
    const group = el('optgroup');
    group.label = cat;
    for (const t of items) {
      const opt = el('option', { text: t.name });
      opt.value = String(t.id);
      group.appendChild(opt);
    }
    select.appendChild(group);
  }

  select.addEventListener('change', () => {
    const id = Number(select.value);
    if (!id) {
      state.template = null;
      rebuildVariables();
      rebuildPreview();
      return;
    }
    apiGet<Template>(`/api/templates/${id}`)
      .then((full) => {
        state.template = full;
        rebuildVariables();
        rebuildPreview();
      })
      .catch((e) => setStatus(`템플릿 로드 실패: ${String(e)}`, true));
  });
  return select;
}

function buildCustomerSelect(): HTMLSelectElement {
  const select = el('select', { class: 'ssm-customer' });
  const first = el('option', { text: '고객사 선택…' });
  first.value = '';
  select.appendChild(first);
  for (const c of state.customers) {
    const opt = el('option', { text: c.company_name });
    opt.value = String(c.id);
    select.appendChild(opt);
  }
  select.addEventListener('change', () => {
    const id = Number(select.value);
    state.contact = null;
    if (!id) {
      state.customer = null;
      populateContactSelect();
      rebuildPreview();
      return;
    }
    apiGet<CustomerWithContacts>(`/api/customers/${id}`)
      .then((full) => {
        state.customer = full;
        state.values['고객사명'] = full.company_name;
        state.values['회사명'] = full.company_name;
        populateContactSelect();
        rebuildVariables();
        rebuildPreview();
      })
      .catch((e) => setStatus(`고객사 로드 실패: ${String(e)}`, true));
  });
  return select;
}

function buildContactSelect(): HTMLSelectElement {
  const select = el('select', { class: 'ssm-contact' });
  const first = el('option', { text: '담당자 선택…' });
  first.value = '';
  select.appendChild(first);
  select.addEventListener('change', () => {
    const id = Number(select.value);
    state.contact = state.customer?.contacts.find((c) => c.id === id) ?? null;
    if (state.contact) {
      state.values['담당자명'] = state.contact.name;
      state.toEmail = state.contact.email;
      syncToEmailInput();
      tryLiveFillRecipient(); // 선택은 한 번의 확정 동작이라 바로 반영
    }
    rebuildVariables();
    rebuildPreview();
  });
  return select;
}

function buildRecipientEmail(): HTMLElement {
  const wrap = el('label', { class: 'ssm-field' });
  wrap.appendChild(
    el('span', { text: '받는사람 이메일 (입력하면 Gmail 작성창에도 자동 반영)' }),
  );
  const input = el('input', { class: 'ssm-toemail' });
  input.type = 'email';
  input.placeholder = 'name@company.com';
  input.value = state.toEmail;
  input.addEventListener('input', () => {
    state.toEmail = input.value;
    rebuildPreview();
    scheduleLiveFillRecipient(); // 타이핑 멈춘 뒤 확정 — 매 키 입력마다 칩 생성 방지
  });
  input.addEventListener('blur', () => {
    if (recipientFillTimer) clearTimeout(recipientFillTimer);
    tryLiveFillRecipient();
  });
  wrap.appendChild(input);
  return wrap;
}

async function loadData(): Promise<void> {
  setStatus('불러오는 중…');
  try {
    const [templates, customers] = await Promise.all([
      apiGet<TemplateSummary[]>('/api/templates'),
      apiGet<Customer[]>('/api/customers'),
    ]);
    state.templates = templates;
    state.customers = customers;
    setStatus('백엔드 연결됨 · localhost:3000');
    renderBody();
  } catch (err) {
    setStatus(
      `백엔드에 연결할 수 없습니다. 로컬 서버(npm run dev)를 켜주세요. (${
        err instanceof Error ? err.message : String(err)
      })`,
      true,
    );
  }
}

function renderBody(): void {
  const body = document.querySelector<HTMLElement>(`#${PANEL_ID} .ssm-body`);
  if (!body) return;
  body.innerHTML = '';

  const pickers = el('div', { class: 'ssm-pickers' });
  pickers.appendChild(buildTemplateSelect());
  pickers.appendChild(buildCustomerSelect());
  pickers.appendChild(buildContactSelect());
  pickers.appendChild(buildRecipientEmail());
  body.appendChild(pickers);

  body.appendChild(el('div', { class: 'ssm-vars' }));
  body.appendChild(el('div', { class: 'ssm-preview' }));

  const actions = el('div', { class: 'ssm-actions' });
  const fill = el('button', { class: 'ssm-btn primary', text: '작성창 채우기' });
  fill.addEventListener('click', injectIntoGmail);
  const mark = el('button', { class: 'ssm-btn', text: '보냄 표시' });
  mark.title = 'Gmail에서 발송한 뒤 눌러 이력에 기록';
  mark.addEventListener('click', () => void recordSent());
  actions.appendChild(fill);
  actions.appendChild(mark);
  body.appendChild(actions);
}

function injectStyles(): void {
  if (document.getElementById('ssm-styles')) return;
  // 🦈 상어 이모지를 커서 이미지로. 입력창은 타이핑을 위해 text 커서로 예외 처리.
  const sharkSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><text x="1" y="25" font-size="25">🦈</text></svg>';
  const shark = `url("data:image/svg+xml,${encodeURIComponent(sharkSvg)}") 6 6, auto`;
  const style = el('style');
  style.id = 'ssm-styles';
  style.textContent = `
    #${LAUNCHER_ID}{position:fixed;right:20px;bottom:20px;z-index:2147483000;
      background:#1a73e8;color:#fff;border:none;border-radius:20px;padding:10px 16px;
      font:500 13px/1 system-ui,sans-serif;cursor:${shark};box-shadow:0 2px 8px rgba(0,0,0,.25)}
    #${PANEL_ID}{position:fixed;right:20px;bottom:70px;z-index:2147483000;width:360px;
      max-height:78vh;overflow:auto;background:#fff;border:1px solid #dadce0;border-radius:12px;
      box-shadow:0 4px 20px rgba(0,0,0,.18);font:14px/1.5 system-ui,sans-serif;color:#202124}
    #${PANEL_ID} .ssm-head{display:flex;align-items:center;justify-content:space-between;
      padding:12px 14px;border-bottom:1px solid #eee;position:sticky;top:0;background:#fff;cursor:move}
    #${PANEL_ID} .ssm-title{font-weight:500;color:#1a73e8}
    #${PANEL_ID} .ssm-x{border:none;background:none;font-size:18px;cursor:pointer;color:#5f6368}
    #${PANEL_ID} .ssm-status{padding:8px 14px;font-size:12px;color:#5f6368}
    #${PANEL_ID} .ssm-status.err{color:#c5221f}
    #${PANEL_ID} .ssm-body{padding:6px 14px 14px}
    #${PANEL_ID} h3{margin:12px 0 6px;font-size:12px;color:#5f6368;
      text-transform:uppercase;letter-spacing:.04em;font-weight:500}
    #${PANEL_ID} .ssm-pickers{display:flex;flex-direction:column;gap:6px;margin-top:6px}
    #${PANEL_ID} select,#${PANEL_ID} .ssm-field input{width:100%;padding:6px 8px;
      border:1px solid #dadce0;border-radius:6px;font:13px system-ui,sans-serif;box-sizing:border-box}
    #${PANEL_ID} .ssm-field{display:block;margin:6px 0}
    #${PANEL_ID} .ssm-field span{display:block;font-size:12px;color:#5f6368;margin-bottom:2px}
    #${PANEL_ID} .ssm-prev-subj{font-weight:500;margin:2px 0 6px}
    #${PANEL_ID} .ssm-prev-body{border:1px solid #eee;border-radius:8px;padding:8px 10px;
      font-size:13px;max-height:180px;overflow:auto;background:#fafafa}
    #${PANEL_ID} .ssm-hint{font-size:12px;color:#5f6368;margin-top:6px}
    #${PANEL_ID} .ssm-actions{display:flex;gap:8px;margin-top:12px}
    #${PANEL_ID} .ssm-btn{flex:1;border:1px solid #1a73e8;border-radius:8px;padding:9px;
      font:500 13px system-ui,sans-serif;cursor:pointer;background:#fff;color:#1a73e8}
    #${PANEL_ID} .ssm-btn.primary{background:#1a73e8;color:#fff}
  `;
  document.head.appendChild(style);
}

/** 패널을 런처 바로 위에 붙여 연다 — 같은 위치에서 한 덩어리로 움직이도록. */
function positionPanelNearLauncher(panel: HTMLElement, launcher: HTMLElement): void {
  const r = launcher.getBoundingClientRect();
  panel.style.left = 'auto';
  panel.style.top = 'auto';
  panel.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
  panel.style.bottom = `${Math.max(8, window.innerHeight - r.top + 8)}px`;
}

function mount(): void {
  if (document.getElementById(LAUNCHER_ID)) return;
  injectStyles();

  const panel = el('div');
  panel.id = PANEL_ID;
  const head = el('div', { class: 'ssm-head' });
  head.title = '이 바를 잡고 드래그하면 패널(과 버튼)을 옮길 수 있어요';
  head.appendChild(el('span', { class: 'ssm-title', text: '⠿ SmileShark Mailer' }));
  const headActions = el('div');
  const refresh = el('button', { class: 'ssm-x', text: '↻' });
  refresh.title = '새로고침';
  refresh.addEventListener('click', () => void loadData());
  const close = el('button', { class: 'ssm-x', text: '×' });
  close.title = '닫기';
  close.addEventListener('click', () => closePanel());
  headActions.appendChild(refresh);
  headActions.appendChild(close);
  head.appendChild(headActions);
  panel.appendChild(head);
  panel.appendChild(el('div', { class: 'ssm-status', text: '' }));
  panel.appendChild(el('div', { class: 'ssm-body' }));
  panel.style.display = 'none';
  document.body.appendChild(panel);

  const launcher = el('button', { text: '🦈 SmileShark' });
  launcher.id = LAUNCHER_ID;
  launcher.title = '클릭: 패널 열기 · 드래그: 이동';
  document.body.appendChild(launcher);

  // 런처·패널을 함께 이동. 런처는 클릭으로 패널 토글.
  function openPanel(): void {
    positionPanelNearLauncher(panel, launcher); // 런처 바로 위에 붙여 열기
    panel.style.display = 'block';
    launcher.style.display = 'none'; // 열려있는 동안 런처 숨김 — 헤더가 컨트롤
    void loadData();
  }

  function closePanel(): void {
    // 런처를 패널이 있던 자리(우하단)로 옮겨 다시 보인다 → 한 덩어리 유지.
    launcher.style.display = '';
    const lw = launcher.offsetWidth || 120;
    const pr = panel.getBoundingClientRect();
    launcher.style.right = 'auto';
    launcher.style.bottom = 'auto';
    launcher.style.left = `${Math.max(8, pr.right - lw)}px`;
    launcher.style.top = `${Math.min(pr.bottom + 8, window.innerHeight - 48)}px`;
    panel.style.display = 'none';
  }

  // 열려있는 동안엔 런처가 숨겨지므로 헤더 드래그 = 패널 이동.
  makeGroupDraggable(head, [panel]);
  // 닫혀있을 때 런처 드래그 = 이동, 클릭 = 열기.
  makeGroupDraggable(launcher, [launcher], openPanel);
}

mount();

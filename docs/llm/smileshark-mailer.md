# SmileShark Mailer — 설계 문서 (LLM용)

> **이 문서의 독자**: 본 앱을 구현하는 LLM(Claude). 구현 중 반복 참조하여 컨텍스트 일관성을 유지한다.
>
> **포트폴리오 문서**: 동시에 외부 리뷰어가 읽을 수 있다. 의사결정은 [`docs/decisions/`](../decisions/) ADR을 참조하라.

> ⚠️ **피벗 (2026-06-30) — 반드시 먼저 읽을 것**
> 본 앱은 **Gmail API 직접 발송 → "작성 보조(핸드오프)" 모델**로 전환했다. 앱은 메일을 직접 쏘지 않고, 사용자의 **Gmail 작성창을 채워서** 띄워준다. 발송은 사용자가 Gmail에서 한다.
> - 근거/대안: [ADR-0011](../decisions/0011-send-model-pivot-to-handoff.md) (발송 모델 피벗), [ADR-0012](../decisions/0012-client-topology-web-and-extension.md) (클라이언트 토폴로지)
> - **폐기**: Gmail API·OAuth·토큰저장·배치발송·재시도 (ADR-0003/0005/0007/0008/0009 모두 Superseded). 아래 본문에서 이들을 다루는 §4·§7·§8·§10의 구 내용은 **역사적 기록**이며, 구현은 ADR-0011/0012와 갱신된 §1·§3·§4·§10을 따른다.
> - **새 구조**: 1 백엔드(Fastify+SQLite) + 2 클라이언트 = 웹앱(관리) + 크롬 확장(Gmail 내 실행).

---

## 1. 목적

스마일샤크 Account Manager가 미팅 후속/계약 안내/리포트 등 **유형화된 고객 메일**을, 고객 DB·템플릿 기반으로 **Gmail 작성창에 자동으로 채워** 보내는 도구. 앱은 직접 발송하지 않고(ADR-0011), 본인 Gmail에서 보내므로 보낸편지함·답장 스레드가 유지된다. 실제 패턴은 *공통 폼을 1:1로 회사명·담당자명·이슈만 바꿔 반복 발송*이며 본문은 텍스트 기준.

### 완료 조건 (Done Criteria) — 핸드오프 모델 기준
다음을 모두 충족하면 MVP 완료로 본다:

1. 사용자가 회사 1개를 등록하고 그 회사에 담당자 ≥2명을 등록할 수 있다 (웹 관리 콘솔). *(인증 불필요 — Gmail API를 쓰지 않음)*
2. 템플릿 1개("AWS 파트너십 미팅 공유")가 시드되어 있고, 에디터에서 `{{회사명}}`·`{{담당자명}}` 등 변수를 포함해 편집 가능하다.
3. 사용자가 Chrome에서 Gmail을 연 상태에서, 주입된 패널을 통해 템플릿 + 고객사 + 담당자 1명을 고른다.
4. 변수(이슈 등)를 입력하면, 받는사람·CC·제목·본문이 **렌더링되어 Gmail 작성창에 자동으로 채워진다** (복붙 없이).
5. 사용자는 Gmail 작성창에서 그대로 발송하고, 그 메일은 **본인 Gmail 보낸편지함**에 남는다.
6. (선택) "보냄 표시"를 누르면 메타데이터가 `send_history`에 기록되고 관리 콘솔에서 조회된다.
7. 웹 관리 콘솔에서 템플릿을 수정하면, 확장이 그 변경을 반영한다 (공유 백엔드).

---

## 2. 전제 (Assumptions)

- 사용자 OS: macOS 13+ (Apple Silicon 또는 Intel).
- 사용자는 본인 Mac에서만 실행. 일상 사용 시 로컬 백엔드(`localhost:3000`)를 띄워둔다 (자동실행은 추후).
- 사용자는 **Chrome에서 Gmail에 로그인된 상태**로 사용한다. ~~Google Workspace OAuth 동의 가능~~ → **무효**: 조직 관리자가 서드파티 OAuth 앱 API 접근을 차단했고 본인은 관리자 권한이 없음. 이것이 ADR-0011 피벗의 직접 원인.
- 시그니처 하이퍼링크는 **placeholder URL**로 시드 (예: `https://smileshark.kr/about` — 사용자가 추후 직접 갱신).
- 발송 이력은 사용자가 "보냄 표시"한 메타데이터만 저장 (앱이 발송 주체가 아니므로 Gmail message ID 없음, 본문 HTML 미저장).
- 첨부 파일은 핸드오프로 자동 첨부 불가 — Gmail에서 사용자가 수동 첨부 (앱은 리마인드만).

---

## 3. P0 의사결정 요약

구현 시작 전 다음 ADR이 모두 `Accepted` 상태여야 한다.

| # | 결정 | 요약 | 상태 |
|---|------|------|------|
| [ADR-0001](../decisions/0001-app-framework.md) | 앱 프레임워크 | React + TypeScript (Electron은 선택으로 강등) | Accepted |
| [ADR-0002](../decisions/0002-sqlite-customer-db.md) | 고객 DB | **SQLite (better-sqlite3)** | Accepted |
| [ADR-0004](../decisions/0004-tiptap-editor.md) | 에디터 | **TipTap** (출력은 텍스트/HTML, 핸드오프 시 텍스트 기준) | Accepted |
| [ADR-0006](../decisions/0006-web-first-dev-strategy.md) | 개발 전략 | **웹 우선 (Fastify + Vite)** | Accepted |
| [ADR-0010](../decisions/0010-template-html-storage.md) | 템플릿 저장 포맷 | **HTML 단독** | Accepted |
| [**ADR-0011**](../decisions/0011-send-model-pivot-to-handoff.md) | **발송 모델** | **직접 발송 → 작성 보조(핸드오프). API/OAuth 폐기** | **Accepted** |
| [**ADR-0012**](../decisions/0012-client-topology-web-and-extension.md) | **클라이언트 토폴로지** | **웹앱(관리) + 크롬 확장(Gmail) + 공유 로컬 API** | **Accepted** |

**폐기됨 (Superseded by 0011):** ADR-0003(Gmail API+OAuth+Keychain), ADR-0005(N회 개별 발송), ADR-0007(scope 정책), ADR-0008(토큰 저장), ADR-0009(OAuth 콜백 호스트). 구현된 OAuth·토큰저장 코드는 git 이력에 포트폴리오 자산으로 보존.

---

## 4. 아키텍처 개요

> **현재(피벗 후) 정본 — ADR-0012.** 아래 4.1~4.4는 피벗 이전(Electron 발송 앱) 기록으로 남겨둔다.

**1개 백엔드 + 2개 클라이언트.** 비즈니스 로직·데이터는 Fastify + SQLite에 모으고, 두 클라이언트가 같은 API를 공유한다.

```
            ┌──────────────────────┐
            │  SQLite (.data/)      │   단일 진실 원천
            └──────────▲───────────┘
                       │
            ┌──────────┴───────────┐
            │  Fastify API :3000    │   기존 백엔드 (+ 확장 origin CORS)
            │  routes/ services/    │   CustomerService / ContactService
            │  infra/db (SQLite)    │   TemplateCrudService / templating
            └────▲────────────▲─────┘
       fetch /api│            │fetch /api (chrome.storage 캐시)
       ┌─────────┴──┐  ┌──────┴───────────────────────┐
       │ 웹앱 (관리) │  │ 크롬 확장 MV3 (Gmail 내 실행)   │
       │ Vite :5173 │  │ content script → 패널 주입      │
       │ 고객·템플릿 │  │ 템플릿·고객 선택 → 변수 채움    │
       │ CRUD·편집   │  │ → 작성창 DOM 주입(제목/본문/CC) │
       └────────────┘  └──────────────────────────────┘
```

- **웹앱 = 관리 콘솔**: 기존 React UI(고객·담당자·템플릿 CRUD) 재사용. 발송 UI(ComposePage)·OAuth UI는 핵심 경로에서 제외.
- **크롬 확장 = Gmail 동반자**: Manifest V3, content script가 `mail.google.com`에 패널 주입. 변수 치환 후 작성창 DOM에 주입(텍스트 기준, HTML 가능).
- **공유 백엔드**: 확장은 `http://localhost:3000/api/*`를 `fetch`. Fastify에 `chrome-extension://<id>` CORS 허용. 서버 미가동 대비 `chrome.storage` 캐시.
- **인증 없음**: Google API 미사용. 사용자는 평소 브라우저 Gmail 세션을 그대로 사용.

### (이하 4.1~4.4: 피벗 이전 기록 — 구현 대상 아님)

### 4.1 개발 모드 (Slice 0~7)
```
┌──────────────────────────────────────────────────────────────────┐
│ 브라우저 :5173 — Vite Dev Server (React + HMR)                   │
│   pages / components / store / lib/api.ts (HttpApiClient)        │
└────────────────────┬─────────────────────────────────────────────┘
                     │  fetch('/api/...')  (Vite proxy → :3000)
┌────────────────────▼─────────────────────────────────────────────┐
│ Fastify :3000 — Node.js                                          │
│  routes/         services/         infra/                        │
│   - GET/POST     - SendService     - db (SQLite)                 │
│     /api/*       - TemplateSvc     - GmailClient                 │
│                  - HistorySvc      - OAuthFlow                   │
│                  - AuthService     - TokenStore (encrypted file) │
└──────────────────────────────────────────────────────────────────┘
```

### 4.2 배포 모드 (Slice 8 이후)
```
┌──────────────────────────────────────────────────────────────────┐
│ Electron Renderer — 같은 React 코드                              │
│   lib/api.ts (IpcApiClient — window.api.*)                       │
└────────────────────┬─────────────────────────────────────────────┘
                     │  ipcRenderer (contextBridge)
┌────────────────────▼─────────────────────────────────────────────┐
│ Electron Main — Node.js                                          │
│  ipc/            services/  (Fastify 라우터와 동일 서비스 호출)   │
│                  infra/                                          │
│                   - db (SQLite, 같은 파일 스키마)                 │
│                   - GmailClient (같은 코드)                       │
│                   - OAuthFlow (같은 코드)                         │
│                   - TokenStore (Keychain via keytar)             │
└──────────────────────────────────────────────────────────────────┘
```

### 4.3 핵심 추상화

**`ApiClient` 인터페이스가 환경 분리의 단일 경계**:

```typescript
// src/shared/api-contract.ts
export interface ApiClient {
  auth: AuthApi;
  customers: CustomerApi;
  contacts: ContactApi;
  templates: TemplateApi;
  attachments: AttachmentApi;
  ccPresets: CcPresetApi;
  send: SendApi;
  history: HistoryApi;
}
```

- **Web 모드**: `HttpApiClient` (fetch 기반)
- **Electron 모드**: `IpcApiClient` (window.api 기반)

렌더러 코드는 `const api: ApiClient = ...`만 보고 동작. 환경 분기는 부트스트랩 시 1회.

### 4.4 보안 원칙
- 비밀 정보(토큰, 클라이언트 시크릿)는 **서버/메인에만 존재**. 프론트에 절대 전달하지 않음.
- 프론트는 "인증되어 있음 + 이메일" 정도만 안다.
- **개발 모드 토큰 저장**: `.data/tokens.enc` (AES-256-GCM, 키는 OS 사용자명 + 머신 ID 파생). dev 한정 보안 수준 수용.
- **배포 모드 토큰 저장**: macOS Keychain via `keytar`.
- Electron: `nodeIntegration: false`, `contextIsolation: true` 강제.

---

## 5. 데이터 모델

### 5.1 ERD

다이어그램: [`erd.mmd`](erd.mmd)
(mmdc 미설치로 PNG 미생성. `mmdc -i erd.mmd -o erd.png -b transparent -s 4`로 렌더링 가능)

### 5.2 테이블 정의

#### `customer`
| 컬럼 | 타입 | 제약 |
|------|------|------|
| id | INTEGER | PK, AUTOINCREMENT |
| company_name | TEXT | NOT NULL |
| domain | TEXT | nullable |
| aws_account_id | TEXT | nullable |
| notes | TEXT | nullable |
| created_at | DATETIME | NOT NULL DEFAULT CURRENT_TIMESTAMP |
| updated_at | DATETIME | NOT NULL DEFAULT CURRENT_TIMESTAMP |

인덱스: `CREATE INDEX idx_customer_company_name ON customer(company_name)`

#### `contact`
| 컬럼 | 타입 | 제약 |
|------|------|------|
| id | INTEGER | PK, AUTOINCREMENT |
| customer_id | INTEGER | NOT NULL, FK → customer(id) ON DELETE CASCADE |
| name | TEXT | NOT NULL |
| email | TEXT | NOT NULL, CHECK(email LIKE '%@%') |
| role | TEXT | nullable |
| phone | TEXT | nullable |
| is_primary | BOOLEAN | NOT NULL DEFAULT 0 |
| created_at | DATETIME | NOT NULL DEFAULT CURRENT_TIMESTAMP |
| updated_at | DATETIME | NOT NULL DEFAULT CURRENT_TIMESTAMP |

인덱스: `CREATE INDEX idx_contact_customer ON contact(customer_id)`, `CREATE UNIQUE INDEX idx_contact_email ON contact(email)`

#### `template`
| 컬럼 | 타입 | 제약 |
|------|------|------|
| id | INTEGER | PK, AUTOINCREMENT |
| name | TEXT | NOT NULL UNIQUE |
| subject_template | TEXT | NOT NULL (예: `[{{고객사명}}] AWS 파트너십 미팅 공유드립니다`) |
| body_html_template | TEXT | NOT NULL (TipTap이 출력한 HTML, `{{변수}}` 토큰 포함) |
| variables_schema | TEXT (JSON) | NOT NULL (예: `[{"key":"고객사명","label":"고객사명","required":true,"type":"text"}, ...]`) |
| default_cc_preset_id | INTEGER | nullable, FK → cc_preset(id) |
| created_at | DATETIME | NOT NULL DEFAULT CURRENT_TIMESTAMP |
| updated_at | DATETIME | NOT NULL DEFAULT CURRENT_TIMESTAMP |

#### `attachment`
재사용 첨부파일 라이브러리.
| 컬럼 | 타입 | 제약 |
|------|------|------|
| id | INTEGER | PK, AUTOINCREMENT |
| display_name | TEXT | NOT NULL (예: `회사소개서.pdf`) |
| file_path | TEXT | NOT NULL (앱 데이터 디렉토리 내 절대경로) |
| size_bytes | INTEGER | NOT NULL |
| mime_type | TEXT | NOT NULL |
| created_at | DATETIME | NOT NULL DEFAULT CURRENT_TIMESTAMP |

#### `cc_preset`
| 컬럼 | 타입 | 제약 |
|------|------|------|
| id | INTEGER | PK, AUTOINCREMENT |
| name | TEXT | NOT NULL UNIQUE (예: `영업미팅용`, `기술미팅용`) |
| emails | TEXT (JSON) | NOT NULL (예: `["sales@smileshark.kr","am-team@smileshark.kr"]`) |
| created_at | DATETIME | NOT NULL DEFAULT CURRENT_TIMESTAMP |

#### `template_attachment` (M:N)
| 컬럼 | 타입 |
|------|------|
| template_id | INTEGER FK CASCADE |
| attachment_id | INTEGER FK CASCADE |

PK: (template_id, attachment_id)

#### `send_history`
| 컬럼 | 타입 | 제약 |
|------|------|------|
| id | INTEGER | PK, AUTOINCREMENT |
| customer_id | INTEGER | FK → customer(id), nullable (회사 삭제 시 이력 보존) |
| contact_id | INTEGER | FK → contact(id), nullable |
| template_id | INTEGER | FK → template(id), nullable |
| subject_rendered | TEXT | NOT NULL |
| gmail_message_id | TEXT | nullable (성공 시 설정) |
| gmail_thread_id | TEXT | nullable |
| cc_emails | TEXT (JSON) | NOT NULL |
| status | TEXT | NOT NULL CHECK(status IN ('sent','failed','retrying')) |
| error_message | TEXT | nullable |
| sent_at | DATETIME | NOT NULL DEFAULT CURRENT_TIMESTAMP |

인덱스: `CREATE INDEX idx_history_contact ON send_history(contact_id, sent_at)`, `CREATE INDEX idx_history_status ON send_history(status)`

#### `send_history_attachment` (M:N)
PK: (send_history_id, attachment_id)

### 5.3 마이그레이션 정책
- 마이그레이션 파일: `src/main/db/migrations/NNNN_description.sql`
- 앱 시작 시 `migrations` 디렉토리 스캔 → 미적용 파일 순차 실행
- 적용 이력 테이블 `_migrations(id INTEGER PK, name TEXT UNIQUE, applied_at DATETIME)`

---

## 6. 모듈/파일 구조

웹/일렉트론 두 환경이 같은 `services/` + `infra/`를 공유하도록 4축 분리:

```
smileshark-mailer/
├── package.json
├── tsconfig.json
├── vite.config.ts                     # Web 프론트 dev 서버 + proxy
├── .data/                             # gitignored. SQLite + 암호화 토큰 (dev)
├── src/
│   ├── shared/                        # 공통 (양 환경 모두)
│   │   ├── api-contract.ts            # ApiClient 인터페이스
│   │   ├── types.ts                   # Customer, Contact, Template, ...
│   │   └── templating.ts              # {{변수}} 치환 순수 함수
│   │
│   ├── server/                        # ─── 도메인 + 인프라 (공유)
│   │   ├── services/
│   │   │   ├── SendService.ts
│   │   │   ├── TemplateService.ts
│   │   │   ├── HistoryService.ts
│   │   │   ├── CustomerService.ts
│   │   │   ├── TemplateCrudService.ts
│   │   │   ├── AttachmentService.ts
│   │   │   ├── CcPresetService.ts
│   │   │   └── AuthService.ts
│   │   └── infra/
│   │       ├── db/
│   │       │   ├── index.ts
│   │       │   ├── migrate.ts
│   │       │   └── migrations/
│   │       │       ├── 0001_initial_schema.sql
│   │       │       └── 0002_seed_template.sql
│   │       ├── gmail/
│   │       │   ├── GmailClient.ts
│   │       │   └── mimeBuilder.ts
│   │       ├── oauth/
│   │       │   └── OAuthFlow.ts
│   │       ├── token-store/
│   │       │   ├── TokenStore.ts            # 인터페이스
│   │       │   ├── EncryptedFileTokenStore.ts   # web 모드
│   │       │   └── KeychainTokenStore.ts        # electron 모드
│   │       └── fs/
│   │           └── AttachmentStorage.ts
│   │
│   ├── web/                           # ─── Fastify 어댑터 (dev only)
│   │   ├── index.ts                   # Fastify 부트
│   │   └── routes/
│   │       ├── auth.ts
│   │       ├── customers.ts
│   │       ├── contacts.ts
│   │       ├── templates.ts
│   │       ├── attachments.ts
│   │       ├── ccPresets.ts
│   │       ├── send.ts
│   │       └── history.ts
│   │
│   ├── electron/                      # ─── Electron 어댑터 (Slice 8)
│   │   ├── main.ts                    # app + BrowserWindow
│   │   ├── preload.ts                 # contextBridge로 window.api
│   │   └── ipc/                       # routes/와 일대일 매핑
│   │       └── (Slice 8에서 추가)
│   │
│   └── renderer/                      # ─── React UI (양 환경 공유)
│       ├── main.tsx                   # 환경 감지 후 ApiClient 주입
│       ├── App.tsx
│       ├── pages/
│       │   ├── ComposePage.tsx
│       │   ├── CustomersPage.tsx
│       │   ├── TemplatesPage.tsx
│       │   ├── HistoryPage.tsx
│       │   └── SettingsPage.tsx
│       ├── components/
│       │   ├── editor/
│       │   │   ├── TipTapEditor.tsx
│       │   │   └── VariableNode.ts
│       │   ├── compose/
│       │   │   ├── TemplatePicker.tsx
│       │   │   ├── CustomerPicker.tsx
│       │   │   ├── RecipientChecklist.tsx
│       │   │   ├── VariableForm.tsx
│       │   │   ├── CcPresetSelector.tsx
│       │   │   ├── AttachmentChecklist.tsx
│       │   │   └── PreviewPager.tsx
│       │   ├── auth/
│       │   │   └── SignInButton.tsx
│       │   └── ui/                    # shadcn/ui
│       ├── lib/
│       │   ├── api.ts                 # api: ApiClient (환경별 주입 결과)
│       │   ├── HttpApiClient.ts       # fetch 기반 구현
│       │   └── IpcApiClient.ts        # window.api 기반 (Slice 8)
│       └── store/
│           ├── composer.ts
│           └── auth.ts
├── tests/
│   ├── unit/
│   ├── integration/
│   └── fixtures/
└── docs/
    ├── llm/
    │   ├── smileshark-mailer.md
    │   └── erd.mmd
    └── decisions/
```

**의존성 방향 규칙**:
- `renderer/` → `shared/`만 의존. `server/`를 import 금지.
- `web/`, `electron/` → `server/services/`, `shared/`만 의존.
- `server/services/` → `server/infra/`, `shared/`만 의존. `web/`, `electron/`, `renderer/`를 절대 import 금지.

---

## 7. 핵심 API/함수 시그니처

### 7.1 IPC 계약 (`src/shared/ipc-contracts.ts`)

```typescript
// 각 채널은 (request) => Promise<response> 형태
export interface IpcContract {
  // ── 인증
  'auth:status': () => Promise<{ authenticated: boolean; email?: string }>;
  'auth:signIn': () => Promise<{ success: boolean; email: string }>;
  'auth:signOut': () => Promise<{ success: boolean }>;

  // ── 고객
  'customers:list': () => Promise<Customer[]>;
  'customers:get': (id: number) => Promise<CustomerWithContacts | null>;
  'customers:create': (input: CreateCustomerInput) => Promise<Customer>;
  'customers:update': (id: number, patch: Partial<CreateCustomerInput>) => Promise<Customer>;
  'customers:delete': (id: number) => Promise<void>;

  // ── 담당자
  'contacts:create': (input: CreateContactInput) => Promise<Contact>;
  'contacts:update': (id: number, patch: Partial<CreateContactInput>) => Promise<Contact>;
  'contacts:delete': (id: number) => Promise<void>;

  // ── 템플릿
  'templates:list': () => Promise<Template[]>;
  'templates:get': (id: number) => Promise<TemplateWithAttachments | null>;
  'templates:create': (input: CreateTemplateInput) => Promise<Template>;
  'templates:update': (id: number, patch: Partial<CreateTemplateInput>) => Promise<Template>;

  // ── 첨부
  'attachments:list': () => Promise<Attachment[]>;
  'attachments:add': (sourcePath: string, displayName?: string) => Promise<Attachment>;
  'attachments:delete': (id: number) => Promise<void>;

  // ── CC 프리셋
  'ccPresets:list': () => Promise<CcPreset[]>;
  'ccPresets:create': (input: { name: string; emails: string[] }) => Promise<CcPreset>;

  // ── 발송 (핵심)
  'send:preview': (req: SendRequest) => Promise<RenderedEmail[]>;  // 수신자별 렌더 결과
  'send:execute': (req: SendRequest) => Promise<SendBatchResult>;
  'send:retry': (failedHistoryIds: number[]) => Promise<SendBatchResult>;

  // ── 이력
  'history:list': (filter?: HistoryFilter) => Promise<SendHistoryEntry[]>;
}

export interface SendRequest {
  templateId: number;
  customerId: number;
  contactIds: number[];              // 수신자 N명
  variables: Record<string, string>; // {{key}} → 사용자 입력 값
  ccEmails: string[];                // CcPreset에서 펼친 결과
  attachmentIds: number[];
}

export interface RenderedEmail {
  contactId: number;
  toEmail: string;
  subject: string;
  bodyHtml: string;
  ccEmails: string[];
  attachmentIds: number[];
}

export interface SendBatchResult {
  total: number;
  succeeded: { historyId: number; contactId: number; gmailMessageId: string }[];
  failed:    { historyId: number; contactId: number; error: string }[];
}
```

### 7.2 GmailClient (`src/main/infra/gmail/GmailClient.ts`)

```typescript
export class GmailClient {
  constructor(private oauth: OAuthClient) {}

  /** 단일 메일 발송. 성공 시 message ID 반환. */
  async sendOne(input: {
    fromEmail: string;     // 인증된 사용자 자기 자신
    toEmail: string;
    ccEmails: string[];
    subject: string;
    bodyHtml: string;
    attachments: { path: string; displayName: string; mimeType: string }[];
  }): Promise<{ messageId: string; threadId: string }>;
}
```

내부 동작:
1. `mimeBuilder.build(input)` → RFC 5322 multipart MIME 문자열.
2. base64url 인코딩 → `users.messages.send` 호출.
3. 응답에서 `id`, `threadId` 추출 후 반환.

### 7.3 SendService (`src/main/services/SendService.ts`)

```typescript
export class SendService {
  constructor(
    private gmail: GmailClient,
    private history: HistoryService,
    private templates: TemplateService,
  ) {}

  /** 다수 수신자에게 순차 발송. 부분 실패 허용. */
  async sendBatch(req: SendRequest): Promise<SendBatchResult>;

  /** ADR-0005 정책: 50ms 간격, 호출당 최대 2회 재시도 (지수 백오프). */
  private async sendWithRetry(rendered: RenderedEmail): Promise<SendOutcome>;
}
```

순서:
1. `templates.renderForRecipients(req)` → `RenderedEmail[]`
2. `for of rendered:`
   - `await sleep(50)` (첫 호출 제외)
   - `try { gmail.sendOne(...) } catch { retry up to 2 }`
   - `history.record(...)` (status='sent' or 'failed')
3. 결과 집계 후 반환.

### 7.4 TemplateService (`src/main/services/TemplateService.ts`)

```typescript
export class TemplateService {
  /** 한 SendRequest를 N명에 대해 N개 RenderedEmail로 전개. */
  renderForRecipients(req: SendRequest): RenderedEmail[];

  /** {{key}} 치환 + HTML 안전 escape. 자동 변수: {{회사명}}, {{담당자명}}. */
  private renderForContact(
    template: Template,
    customer: Customer,
    contact: Contact,
    userVariables: Record<string,string>,
    ccEmails: string[],
    attachmentIds: number[],
  ): RenderedEmail;
}
```

### 7.5 OAuthFlow (`src/main/infra/oauth/OAuthFlow.ts`)

```typescript
export class OAuthFlow {
  /** 동의 화면 띄우고 코드 받아 토큰 교환. Keychain에 저장. */
  async signIn(): Promise<{ email: string }>;

  /** Keychain에서 refresh token 읽어 OAuth2Client 생성. */
  async getAuthorizedClient(): Promise<OAuth2Client | null>;

  /** 토큰 삭제. */
  async signOut(): Promise<void>;
}
```

흐름:
1. 임의 포트(예 51234) 로 listener 생성.
2. `https://accounts.google.com/o/oauth2/v2/auth?...&redirect_uri=http://127.0.0.1:51234/callback` 을 기본 브라우저에서 open.
3. 콜백으로 받은 `code` + `code_verifier`로 `oauth2.token` 교환.
4. id_token에서 email 추출, refresh_token을 Keychain에 저장.

---

## 8. 핵심 흐름 (Sequence)

### 8.1 OAuth 첫 로그인
```
User → SignInButton → ipc:auth.signIn
  → main: OAuthFlow.signIn()
    → open browser (consent screen)
    → loopback callback receives code
    → exchange code → tokens
    → keytar.setPassword('smileshark-mailer', email, refresh_token)
  → return { email }
Renderer: store.auth.setAuthenticated(email)
```

### 8.2 발송 (핵심 시나리오)
```
User selects: template, customer, [contact1, contact2], variables, cc preset, attachments
  → click "2명에게 발송"
  → ipc:send.preview → render N rows → show PreviewPager
  → user confirms → ipc:send.execute
    → SendService.sendBatch:
       for contact1: gmail.sendOne → history.record(sent, msgId1)
       sleep(50)
       for contact2: gmail.sendOne → history.record(sent, msgId2)
    → return { total:2, succeeded:[...], failed:[] }
  → Renderer: toast "2명 모두 발송 완료" + history page에 2 rows 표시
```

### 8.3 부분 실패 + 재시도
```
sendBatch returns { succeeded:[1], failed:[{historyId:42, contactId:7, error:"401"}] }
  → UI: "1명 성공, 1명 실패. [실패 재시도]"
  → user → ipc:send.retry([42])
    → main: history.get(42) → reconstruct RenderedEmail from stored fields
              (subject_rendered, cc_emails, attachment_ids는 DB에 있음)
              body는 템플릿+변수에서 재생성
    → gmail.sendOne(...) → history.update(42, sent, msgId)
```

---

## 9. 화면 (Pages & Routes)

| Route | 컴포넌트 | 책임 |
|-------|---------|------|
| `/` | `ComposePage` | 메인 발송 화면 (템플릿/고객/수신자/변수/CC/첨부/미리보기/발송) |
| `/customers` | `CustomersPage` | 회사·담당자 CRUD |
| `/templates` | `TemplatesPage` | 템플릿 CRUD, TipTap 에디터 |
| `/history` | `HistoryPage` | 발송 이력 + Gmail 링크 |
| `/settings` | `SettingsPage` | CC 프리셋, 첨부 라이브러리, OAuth 상태 |

### 9.1 ComposePage 핵심 컴포넌트 트리
```
<ComposePage>
  <TemplatePicker />        ─ 템플릿 변경 시 변수 폼 재구성
  <CustomerPicker />        ─ 회사 선택 → 그 회사의 담당자 로드
  <RecipientChecklist />    ─ 담당자 멀티 선택
  <VariableForm />          ─ template.variables_schema 기반 입력
  <CcPresetSelector />      ─ 프리셋 선택 + 추가 이메일 수동 입력
  <AttachmentChecklist />   ─ 라이브러리에서 선택 + 임시 첨부
  <PreviewPager />          ─ 수신자별 렌더된 메일 페이지네이션
  <SendButton />            ─ "N명에게 발송"
</ComposePage>
```

---

## 10. 구현 순서 — MVP 슬라이스

각 슬라이스는 **사용자가 브라우저에서 직접 클릭/확인 가능한 기능 단위**다. 슬라이스 끝마다:
1. 단위 + 통합 테스트 통과
2. 브라우저에서 수동 검증 (정의된 검증 시나리오)
3. 사용자 승인
4. Git 커밋

다음 슬라이스로 넘어가기 전 위 4단계 필수.

> ⚠️ **피벗 후 로드맵 (정본).** 아래 표가 현재 계획이다. 그 아래 "### Slice 0~9"의 원본 중 **0~3은 완료/유효**, **4~9는 ADR-0011 피벗으로 폐기**되고 R1~R5로 대체된다 (역사적 기록으로 남김).

| 단계 | 내용 | 상태 |
|---|---|---|
| Slice 0~3 | 백엔드 + 고객/담당자 CRUD + 템플릿 CRUD + 에디터 | ✅ 완료 (OAuth는 은퇴) |
| **R1** | 백엔드 준비: 확장용 CORS 허용 + `src/shared/templating.ts` (`{{회사명}}`·`{{담당자명}}` + 사용자 변수 치환 순수 함수) + 템플릿 `variables_schema` 사용 | ✅ 완료 |
| **R2** | 크롬 확장 골격: MV3 manifest, content script가 Gmail에 패널 주입, 빌드 셋업, `localhost:3000`에서 템플릿·고객 fetch + 표시 | ✅ 완료 |
| **R3** | 작성창 주입(핵심): Gmail compose 감지 → 제목/본문 주입(서명 보존) + 패널 내 변수 입력 폼 + 패널·런처 드래그 이동. (받는사람은 사용자가 Gmail에서 직접 입력) | ✅ 완료 |
| **R4** | 마감: 수동 "보냄 표시" 로그 ✅ + 콜드메일 직접 이메일 입력·담당자 매칭 ✅ + 런처·패널 그룹 드래그 ✅ / (남음) `chrome.storage` 캐시·위치 기억, CC 프리셋, 웹 콘솔 단계·변수 편집 | 진행 중 |
| **R5** | README + 데모(GIF) + 아키텍처 다이어그램 + ADR 인덱스 (포트폴리오) | |

**R1~R5 검증 원칙**: R2부터는 "확장을 Chrome에 언팩 로드 → Gmail에서 동작 확인"이 수동 검증 단계가 된다. 단위/통합 테스트는 순수 함수(templating)·API·렌더링 로직 위주(외부 발송 mock 불필요 — 발송을 안 하므로).

---

### Slice 0 — 부트스트랩 (Hello World 왕복)
**목표**: 프론트 ↔ 백엔드 통신 1회 성공.

대상:
- `package.json`, `tsconfig.json`, `vite.config.ts` (프록시 `/api`→`:3000`)
- `src/web/index.ts` — Fastify, `GET /api/health` → `{ok:true, ts:...}`
- `src/renderer/main.tsx` + `App.tsx` — fetch로 health 호출 후 화면에 표시
- `src/shared/api-contract.ts` — 비어있는 ApiClient 인터페이스 + `health()` 메서드
- `src/renderer/lib/HttpApiClient.ts` — health만 구현

**검증**: `npm run dev` 시 브라우저 `localhost:5173`에 "Backend OK at {timestamp}" 표시.

**테스트**: 백엔드 health 핸들러 단위 테스트.

---

### Slice 1 — 고객/담당자 CRUD
**목표**: 브라우저에서 회사 등록 + 그 회사에 담당자 N명 추가/수정/삭제.

대상:
- DB: 마이그레이션 `0001_initial_schema.sql` (전체 테이블 생성하되 사용은 customer, contact만)
- `server/services/CustomerService.ts` (list/get/create/update/delete)
- `server/services/ContactService.ts`
- `web/routes/customers.ts`, `web/routes/contacts.ts`
- `renderer/pages/CustomersPage.tsx`
- `renderer/lib/HttpApiClient.ts` 확장

**검증**: 회사 1개 + 담당자 2명 등록, 새로고침 후 유지, 1명 삭제 후 1명만 남음.

**테스트**:
- 단위: 각 서비스 메서드 (실제 SQLite + 트랜잭션)
- 통합: API 라우트 supertest

---

### Slice 2 — Google OAuth 로그인 (토큰 저장만, 실제 API 호출은 Slice 4)
**목표**: Workspace 계정으로 로그인 → 사용자 이메일이 헤더에 표시 → 로그아웃 가능. **이번 슬라이스에서는 Gmail API 실 호출 없음.** 토큰을 받아 안전하게 저장하는 것까지가 범위.

**관련 ADR**:
- [ADR-0003](../decisions/0003-gmail-api-oauth-keychain.md) — Gmail API + OAuth + Keychain (umbrella)
- [ADR-0007](../decisions/0007-gmail-oauth-scope-policy.md) — scope 정책
- [ADR-0008](../decisions/0008-token-storage-dev-prod-split.md) — 토큰 저장 dev/prod 분리
- [ADR-0009](../decisions/0009-oauth-callback-host.md) — 콜백 호스트 (dev Fastify)

**Scope**: `gmail.send` + `gmail.readonly` + `openid` + `email` (ADR-0007).

**플로우**:
```
[UI] Connect Gmail 클릭
  → POST /api/auth/google/start
      ← Fastify가 state + PKCE verifier 메모리에 저장, 동의 URL 반환
  → 브라우저 새 탭 열림 (window.open) → Google 동의 화면
  → Google 리다이렉트: GET /auth/google/callback?code=...&state=...
      → Fastify가 state 검증 → code + verifier로 token 교환
      → ID token에서 email 추출, TokenStore.save(...)
      → "이 창은 닫아도 됩니다" HTML 응답
  → 원래 SPA 창: 폴링 또는 BroadcastChannel로 /api/auth/google/status 재조회
  → UI: "Connected as jb.jang@smileshark.kr" + Disconnect 버튼
```

**대상 파일**:
- `src/server/infra/oauth/OAuthConfig.ts` — `.env`에서 client_id/secret/scopes 로드 + 검증
- `src/server/infra/oauth/PkceCodec.ts` — verifier 생성 (43자 base64url) + challenge SHA-256
- `src/server/infra/oauth/AuthFlow.ts` — start(state, verifier 발급) / exchange(code → tokens)
- `src/server/infra/oauth/AuthStateStore.ts` — in-memory Map<state, {verifier, createdAt}>, 10분 TTL
- `src/server/infra/token-store/TokenStore.ts` — 인터페이스 (ADR-0008)
- `src/server/infra/token-store/FileTokenStore.ts` — AES-256-GCM 구현 (`.data/google-token.json` + `.data/.token-key`)
- `src/server/infra/token-store/InMemoryTokenStore.ts` — 테스트용
- `src/server/services/AuthService.ts` — start / handleCallback / getStatus / disconnect
- `src/web/routes/auth.ts` — POST `/api/auth/google/start`, GET `/auth/google/callback`, GET `/api/auth/google/status`, POST `/api/auth/google/disconnect`
- `src/shared/types.ts` — `AuthStatus = { connected: boolean; email?: string; scopes?: string[] }`
- `src/shared/api-contract.ts` — AuthApi 추가
- `src/renderer/lib/HttpApiClient.ts` — auth 메서드
- `src/renderer/components/auth/AuthChip.tsx` — 헤더에 표시할 작은 컴포넌트
- `src/renderer/pages/HomePage.tsx` — 큰 카드로도 표시

**환경변수** (.env, gitignored):
```
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
GOOGLE_OAUTH_REDIRECT_URI=http://127.0.0.1:3000/auth/google/callback
```
서버 부팅 시 누락이면 명확한 에러로 실패 (silent fallback 금지).

**테스트**:
- 단위:
  - `PkceCodec`: verifier 형식 + challenge 결정성
  - `FileTokenStore`: encrypt → save → load → decrypt 라운드트립, 키 파일 부재 시 자동 생성, 손상된 파일 처리
  - `AuthService.handleCallback`: mock된 token endpoint 응답으로 토큰 저장 검증, state 불일치 시 거부, 만료된 state 거부
  - `AuthStateStore`: TTL 만료 동작
- 통합:
  - `/api/auth/google/start` → URL 형식 검증 (client_id/scope/state/code_challenge 모두 포함)
  - `/auth/google/callback` (Google token endpoint를 `nock`/`msw`로 mock) → 토큰 저장 + 상태 변경
  - `/api/auth/google/status` → 연결 전/후
  - `/api/auth/google/disconnect` → 토큰 파일 삭제
- **회귀**: Slice 0 health + Slice 1 customers/contacts 전체. 기존 56 테스트 그대로 통과해야 함.

**검증** (수동 브라우저):
- 사용자가 OAuth client 만든 후 .env 설정 → Connect Gmail 클릭 → Google 화면에서 동의 → 헤더에 이메일 표시
- Disconnect → 상태 초기화 + `.data/google-token.json` 삭제 확인
- 재시작 후에도 토큰 유지 (refresh 시뮬레이션은 Slice 4에서)

**전제** (사용자 작업, 병렬 진행):
- Google Cloud Console에서 프로젝트 생성 → Gmail API enable → OAuth consent screen (Internal) → OAuth client (Desktop app type) → client_id/secret 확보 → `.env`에 기입
- README의 "Getting Started" 섹션에 상세 가이드 작성 (Slice 9에서 완성)

**보안 룰 재확인**:
- `.env`, `.data/google-token.json`, `.data/.token-key`는 모두 `.gitignore`에 포함되어야 함
- 평문 토큰 로깅 절대 금지 (logger에 sanitize)
- access_token 만료 갱신 로직은 Slice 4(실제 API 사용 시점)에서 추가

---

### Slice 3 — 템플릿 CRUD + TipTap 에디터
**목표**: 시드된 "AWS 파트너십 미팅 공유" 템플릿을 에디터에서 열고 편집 + 저장.

**관련 ADR**:
- [ADR-0004](../decisions/0004-tiptap-editor.md) — TipTap 채택
- [ADR-0010](../decisions/0010-template-html-storage.md) — HTML 단독 저장 (ProseMirror JSON 미저장)

**스키마**: `template` 테이블은 `0001_initial_schema.sql`에 이미 정의됨. 신규 마이그레이션 불필요.
- 사용 컬럼: `id`, `name`(제목), `subject_template`(메일 제목), `body_html_template`(TipTap HTML), `created_at`, `updated_at`
- `variables_schema` 컬럼은 기본값 `'[]'`으로 두고 Slice 3에서는 사용하지 않음 (Slice 4+)

**대상 파일**:
- 마이그레이션 `0002_seed_template.sql` — "AWS 파트너십 미팅 공유" 템플릿 1건 시드 (볼드/하이라이트/표 포함 HTML)
- `server/services/TemplateCrudService.ts` — list/get/create/update/delete
- `web/routes/templates.ts` — `GET/POST /api/templates`, `GET/PUT/DELETE /api/templates/:id`
- `renderer/components/editor/TipTapEditor.tsx` — StarterKit + Table + Highlight + Link + Placeholder
  - 저장: `editor.getHTML()` → `body_html_template`
  - 로드: `editor.setContent(body_html_template)`
- `renderer/pages/TemplatesPage.tsx` — 좌측 목록 + 우측 편집 패널 (이름 입력 + 메일 제목 입력 + TipTap 에디터)
- `shared/types.ts` 확장 — `Template`, `CreateTemplateInput`
- `shared/api-contract.ts` 확장 — `TemplateApi`
- `renderer/lib/HttpApiClient.ts` 확장 — templates 메서드

**Slice 3 범위 제한** (의도적 누락):
- `{{변수}}` VariableMark 커스텀 노드 → Slice 4+. 에디터에 `{{고객사명}}` 텍스트를 입력할 수 있으나 일반 텍스트로 처리됨.
- 변수 치환 로직 → Slice 4+.
- 첨부 파일 연결 (`template_attachment`) → Slice 6.
- CC 프리셋 연결 (`default_cc_preset_id`) → Slice 6.

**API**:
```
GET    /api/templates         → [{id, name, subject_template, created_at, updated_at}]  // body_html_template 제외 (목록 성능)
POST   /api/templates         → {name, subject_template, body_html_template}
GET    /api/templates/:id     → Template (body_html_template 포함)
PUT    /api/templates/:id     → 부분 업데이트 {name?, subject_template?, body_html_template?}
DELETE /api/templates/:id     → 204
```

**검증**:
- A: TemplatesPage 접속 → 시드 템플릿 "AWS 파트너십 미팅 공유"가 목록에 표시
- B: 클릭 → TipTap 에디터에 노란 하이라이트/취소선/표가 정상 렌더링
- C: 본문 일부 수정 → 저장 → 새로고침 후 변경사항 유지
- D: 새 템플릿 생성 → 목록에 추가됨 → 삭제 → 목록에서 제거
- E: 제목(`name`) + 메일 제목(`subject_template`) 수정 가능

**테스트**:
- 단위: `TemplateCrudService` — list/get/create/update/delete (실제 SQLite)
- 통합: `GET/POST/PUT/DELETE /api/templates` 라우트
- 회귀: Slice 0~2 테스트 전체 통과

---

> 🗄️ **아래 Slice 4~9는 ADR-0011 피벗으로 폐기됨 (역사적 기록).** 직접 발송(Gmail API)·배치 발송·Electron 래핑을 전제하므로 구현하지 않는다. 현재 계획은 위 R1~R5 표를 따른다.

### Slice 4 — 단일 메일 발송 (최소 viable send) [폐기됨]
**목표**: 템플릿 + 1명 담당자 선택 → 발송 버튼 → **본인이 실제 메일 수신**.

대상:
- `server/infra/gmail/mimeBuilder.ts` (HTML, no attachment, no CC 케이스만)
- `server/infra/gmail/GmailClient.ts` — `sendOne` 구현
- `server/services/TemplateService.ts` — `renderForContact` ({{회사명}}, {{담당자명}} + 사용자 변수)
- `server/services/SendService.ts` — `sendBatch` 단순 버전 (N=1, 재시도 없음)
- `web/routes/send.ts` — `POST /api/send/execute`
- `renderer/pages/ComposePage.tsx` — 임시 단순 UI (템플릿/고객/담당자 1명 선택 + 변수 입력 + 발송)

**검증**: 본인 이메일을 담당자로 등록 → 발송 → Gmail 받은편지함에서 수신 + 모든 서식(하이라이트/표/링크) 정상 렌더링.

**테스트**:
- 단위: mimeBuilder 출력이 RFC 5322 파서 통과
- 단위: TemplateService 변수 치환 + HTML escape (XSS 방지)
- 통합: SendService를 GmailClient mock으로 호출

---

### Slice 5 — 다수 수신자 개별 발송 + 미리보기
**목표**: 회사 1개 + 담당자 2명 체크 → **2건 개별 발송** + 발송 전 수신자별 미리보기.

대상:
- `server/services/TemplateService.ts` — `renderForRecipients` (N명 전개)
- `server/services/SendService.ts` — N회 순차 + 50ms 지연 + 2회 재시도 (ADR-0005)
- `web/routes/send.ts` — `POST /api/send/preview`, `POST /api/send/execute` 확장
- `renderer/components/compose/RecipientChecklist.tsx`
- `renderer/components/compose/PreviewPager.tsx` (1/2, 2/2 페이지네이션)
- `renderer/pages/ComposePage.tsx` 확장

**검증**: 본인 이메일 + 본인 다른 이메일을 담당자 2명으로 등록 → 발송 → 2건 수신 + 인사말이 각각 다름.

**테스트**:
- 단위: SendService에 GmailClient mock — 3명 중 2번째만 실패 시나리오 → 1·3 성공, 2 failed 기록
- 통합: 50ms 지연이 실제 적용되는지 (총 소요시간 측정)

---

### Slice 6 — CC 프리셋 + 첨부 라이브러리
**목표**: 첨부 PDF 추가 + 팀 CC 자동 포함.

대상:
- `server/services/CcPresetService.ts`, `AttachmentService.ts`
- `server/infra/fs/AttachmentStorage.ts` — `.data/attachments/`로 복사 + uuid 파일명
- `web/routes/ccPresets.ts`, `web/routes/attachments.ts` (multipart upload)
- `server/infra/gmail/mimeBuilder.ts` 확장 — multipart/mixed + base64 첨부
- `renderer/components/compose/CcPresetSelector.tsx`
- `renderer/components/compose/AttachmentChecklist.tsx`
- `renderer/pages/SettingsPage.tsx` — CC 프리셋/첨부 라이브러리 관리

**검증**: 회사소개서 PDF 업로드 → CC 프리셋 "영업미팅용" 생성 → 발송 시 CC 자동 + PDF 첨부 → 수신 메일에서 PDF 다운로드 가능.

**테스트**:
- 단위: mimeBuilder가 multipart/mixed로 첨부 인코딩
- 통합: 첨부 업로드 → 파일시스템 저장 → 메일 발송 라운드트립

---

### Slice 7 — 발송 이력 + 재시도
**목표**: 모든 발송이 이력에 기록 + 실패만 골라 재시도 가능.

대상:
- `server/services/HistoryService.ts` — `record`, `list`, `getById`
- `server/services/SendService.ts` — 발송 시 자동 record + 실패 시 `retry(historyIds)` 메서드
- `web/routes/history.ts`, `web/routes/send.ts` (`/retry` 추가)
- `renderer/pages/HistoryPage.tsx` — 리스트 + Gmail 메시지 링크
- `renderer/pages/ComposePage.tsx` — 발송 결과 토스트 + "실패 재시도" 버튼

**검증**:
1. 정상 발송 → 이력에 2건 sent + Gmail 링크 클릭 시 해당 메일로 점프
2. 인위 실패 시나리오 (예: 토큰 무효화) → failed 기록 + 재시도 버튼 → 토큰 갱신 후 재시도 → sent로 변경

**테스트**: 부분 실패 → 재시도 → 성공 시나리오 통합 테스트.

---

### Slice 8 — Electron 래핑
**목표**: 같은 코드가 macOS `.app`으로 실행.

대상:
- `electron-vite` 추가 + `src/electron/main.ts`, `preload.ts`
- `src/electron/ipc/*.ts` — 각 `web/routes/*.ts`를 IPC 핸들러로 미러링
- `src/renderer/lib/IpcApiClient.ts` 구현
- `src/renderer/main.tsx` — `window.api` 존재 여부로 ApiClient 분기
- `KeychainTokenStore.ts` 구현 (keytar)
- `package.json` — `npm run electron:dev`, `electron:build` 추가
- macOS `.app` 빌드 (코드사이닝 생략)

**검증**: `electron:dev` 실행 시 Slice 0~7의 모든 검증 시나리오가 데스크톱 앱에서 동일 동작. 토큰이 Keychain에 저장됨 (`security find-generic-password -s smileshark-mailer`).

**테스트**: 핵심 E2E 시나리오를 Playwright로 (Electron 모드도 동일).

---

### Slice 9 — README + 포트폴리오 마무리
**목표**: 외부 리뷰어가 30초 안에 이 프로젝트의 핵심을 이해.

대상:
- `README.md` — 데모 GIF, 아키텍처 다이어그램, ADR 인덱스 링크, 실행 방법
- 시드 데모 데이터 (`seed.sqlite`)
- 데모 영상/GIF 캡처

---

## 10.1 슬라이스 간 의존성

```
Slice 0 ──► Slice 1 ──► Slice 2 ──► Slice 3 ──► Slice 4 ──► Slice 5 ──► Slice 6 ──► Slice 7 ──► Slice 8 ──► Slice 9
            (Customers)  (Auth)     (Templates) (Send 1)    (Send N)    (CC+Attach) (History)   (Electron)  (Docs)
```

**원칙**: 한 슬라이스가 끝나기 전에 다음 슬라이스를 시작하지 마라. 슬라이스 완료의 정의는 "검증 시나리오 통과 + 테스트 그린 + 사용자 승인 + 커밋".

---

## 11. 제약 조건

- **언어/스타일**: TypeScript strict 모드. `any` 사용 금지 (외부 라이브러리 unknown 캐스팅은 허용).
- **에러 처리**: IPC 핸들러는 반드시 `try/catch`로 감싸고 직렬화 가능한 에러 형태로 반환. 메인 프로세스에서 throw하면 렌더러 측에서 `Uncaught (in promise) Error` 뜸.
- **로그**: 메인은 `electron-log`, 렌더러는 `console`. 토큰/비밀번호는 절대 로그에 남기지 마라.
- **테스트**:
  - 단위: 순수 함수(`templating`, `mimeBuilder`) + 서비스(Gmail mock)
  - 통합: IPC 흐름 (실제 SQLite + Gmail mock)
  - **외부 API 호출 mock 필수** — 실제 메일이 테스트로 발송되면 안 됨
- **네이밍**:
  - DB 컬럼/테이블: `snake_case`
  - TypeScript 인터페이스/함수: `camelCase`, 클래스: `PascalCase`
  - IPC 채널: `domain:action` 콜론 분리
- **import 순서**: 외부 → 내부 절대 → 상대. `prettier-plugin-organize-imports` 사용.
- **변수 토큰 형식**: 본문/제목 템플릿 변수는 `{{key}}` 형태. 공백 포함 한국어 키 허용 (예: `{{고객사명}}`).
- **시간**: 모든 DATETIME은 UTC. 표시 시점에 Asia/Seoul로 변환.
- **첨부 저장**: `app.getPath('userData')/attachments/{uuid}.{ext}` 형태. 원본 파일 복사 (사용자가 파인더에서 원본 삭제해도 앱은 정상 동작).
- **Gmail API quota**: 50ms 간격 = ~20 req/s. 초과 응답(429) 받으면 1초 추가 백오프.

---

## 12. 검증

각 구현 단계 완료 시 다음을 확인한다.

| 단계 | 검증 방법 |
|------|----------|
| #2 DB | `sqlite3 db.sqlite ".schema"` 출력에 모든 테이블 존재 |
| #4 OAuth | 첫 로그인 후 Keychain Access.app에서 `smileshark-mailer` 항목 확인 |
| #8 MIME | RFC 5322 검증 도구로 출력 파싱 성공 |
| #10 SendService | 단위 테스트: 3명 중 가운데 1명 실패 시나리오 → 1·3번째 성공 + 2번째 failed 기록 |
| #14 E2E | §1 완료 조건 7개 모두 통과 |

---

## 13. MVP 비범위 (Out of Scope)

다음은 의도적으로 MVP에서 제외. 필요해지면 별도 ADR + 설계 보강.

- **자동 첨부** — 핸드오프 모델에서 작성창에 파일을 미리 붙일 수 없음. Gmail에서 수동 첨부 (ADR-0011 Follow-up).
- **발송 결과/성공·실패 추적** — 앱이 발송 주체가 아니므로 message ID·전송 상태 불가. 이력은 수동 "보냄 표시"만.
- **직접 발송(SES/SMTP/Gmail API)** — 관리자 권한 확보 또는 발신 도메인 확보 시 옵션 채널로 재도입 검토 (ADR-0011 superseding 새 ADR 필요).
- 다수 수신자 동시 mail-merge (실제 워크플로우 아님 — ADR-0005 폐기).
- 메일 본문 전체 보관 (현재는 메타데이터만)
- 첨부 inline 이미지
- 메일 스케줄 발송 (예약 발송)
- 멀티 Workspace 계정 (현재 단일 계정)
- 자동 동기화 (Monday.com 마이그레이션 임포터)
- 팀 배포 / 코드사이닝 / notarization
- Windows / Linux 지원
- 본문 검색 (FTS5)
- 메일 답장 threading 추적

---

## 14. 참고

- [`docs/decisions/`](../decisions/) — 모든 의사결정 ADR
- [`docs/llm/erd.mmd`](erd.mmd) — DB 스키마 ERD
- 글로벌 CLAUDE.md — 테스트/마이그레이션/Mermaid 규칙
- 프로젝트 CLAUDE.md — 포트폴리오 ADR 규칙

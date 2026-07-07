# ADR-0006: 웹 우선(Web-First) 개발 전략 — HTTP API로 만들고 마지막에 Electron 래핑

- **Status**: Accepted
- **Date**: 2026-05-23
- **Deciders**: 개발자 (단독)
- **Tags**: development-process, architecture

## Context

ADR-0001에서 **최종 산출물은 Electron 데스크톱 앱**으로 결정했다. 그러나 개발 단계에서 다음 문제가 있다:

- Electron 메인 프로세스 변경 시 앱 재시작 필요 → 빠른 피드백 루프 손상.
- 데스크톱 앱 빌드/패키징은 dev 단계에서 매번 할 필요가 없는 무거운 작업.
- 브라우저 DevTools (네트워크 탭, 성능 프로파일러, React DevTools)가 Electron보다 풍부.
- 사용자는 **MVP 슬라이스 단위로 빌드+테스트**를 반복하기를 원함 → 사이클 속도가 절대적으로 중요.

요구사항:
- 개발 중에는 브라우저에서 즉시 테스트 가능해야 함.
- 마지막에 Electron으로 래핑할 때 **재작성 최소화** (이상적으로 0).
- 데이터 계층(SQLite)은 두 환경 모두에서 그대로 사용 가능해야 함.

## Decision

**채택**: 개발 단계는 **2-프로세스 웹 앱** 구조로 진행한다. 마지막 슬라이스에서 Electron으로 래핑.

### 개발 모드 (Slice 0~7)
```
브라우저 (localhost:5173)
   │  Vite Dev Server (React + HMR)
   │
   │  fetch('/api/...')  (Vite proxy → :3000)
   ▼
Fastify (localhost:3000)
   │
   ├─ SQLite (better-sqlite3)        ← Electron 모드와 동일
   ├─ Gmail API client                ← 동일
   ├─ OAuth 흐름 (loopback :51234)    ← 동일
   └─ 토큰 저장: 암호화 파일 (.data/tokens.enc)   ← Electron 모드는 Keychain
```

### Electron 모드 (Slice 8)
```
Electron Renderer (React, 같은 코드)
   │
   │  window.api.* (IPC via contextBridge)
   ▼
Electron Main (Node.js)
   │
   ├─ SQLite (같은 better-sqlite3 모듈)
   ├─ Gmail API client (같은 코드)
   ├─ OAuth 흐름 (같은 코드)
   └─ 토큰 저장: macOS Keychain (keytar)
```

### 어떻게 재사용을 극대화하는가

**핵심 추상화**: 렌더러 코드는 `ApiClient` 인터페이스에만 의존한다.

```typescript
// src/shared/api-contract.ts
export interface ApiClient {
  customers: CustomerApi;
  contacts: ContactApi;
  templates: TemplateApi;
  // ...
}

// src/web/lib/HttpApiClient.ts (개발 모드)
export class HttpApiClient implements ApiClient { /* fetch 기반 */ }

// src/electron/preload/IpcApiClient.ts (Slice 8)
export class IpcApiClient implements ApiClient { /* IPC 기반 */ }
```

**서버 로직**(Fastify 라우터)과 **메인 프로세스 로직**(IPC 핸들러)은 **얇은 어댑터**가 된다:
- 둘 다 같은 `services/` 디렉토리를 호출.
- Fastify 라우트 핸들러는 `req.body` → `CustomerService.create(...)` → JSON 응답.
- IPC 핸들러는 `event, args` → 같은 `CustomerService.create(...)` → 직렬화 응답.

→ 비즈니스 로직 100% 재사용. 라우팅 계층만 환경별 ~50줄.

## Consequences

### Positive
- **개발 사이클**: Vite HMR로 UI 변경은 ms 단위 반영. 백엔드 변경은 Fastify의 `--watch`로 자동 재시작 (1~2초).
- **디버깅**: 브라우저 DevTools 풀 사용. 네트워크 탭으로 API 호출 가시화.
- **테스트 용이성**: 백엔드를 supertest 등으로 단독 테스트 가능. Electron 컨텍스트 없이도 통합 테스트 가능.
- **포트 비용 최소화**: Slice 8에서 추가하는 코드는 `electron/main.ts`(BrowserWindow + 메뉴) + `electron/preload.ts`(contextBridge) + `IpcApiClient` 정도.

### Negative / Trade-offs
- **두 가지 어댑터 유지**: HTTP 라우터와 IPC 핸들러를 둘 다 가져야 함. 단, 둘 다 얇은 계층이라 부담 작음.
- **OAuth 흐름 차이**: 개발 모드는 브라우저 컨텍스트에서 별도 브라우저 탭으로 동의 화면을 띄움. Electron 모드는 `shell.openExternal` 사용. 흐름 자체는 동일.
- **토큰 저장 차이**: 개발 모드는 암호화 파일(키는 OS 사용자명 파생). 보안 수준이 Keychain보다 낮으나 dev 한정이라 수용. Slice 8에서 Keychain으로 교체.

### Neutral / Follow-ups
- Vite proxy 설정 필수 (`/api` → `http://localhost:3000`) — CORS 회피.
- `.data/` 디렉토리는 `.gitignore`에 추가 (SQLite 파일 + 암호화된 토큰 파일).
- 개발 모드 토큰 파일은 **개인 머신 한정**. 코드에 `if (env.NODE_ENV !== 'electron') showDevModeWarning()` 정도의 안전장치.

## Alternatives Considered

### Alt 1: electron-vite HMR로 처음부터 Electron 환경에서 개발
- **장점**:
  - 환경 통일. 추상화 계층(HttpApiClient vs IpcApiClient) 불필요.
  - 끝까지 같은 코드로 진행.
- **단점**:
  - 렌더러 HMR은 빠르지만 **메인 프로세스 변경 시 Electron 전체 재시작** (3~5초). 빈도 높음.
  - 브라우저 DevTools 대비 Electron DevTools가 기능 일부 제한.
  - 빌드 산출물 크기/실행 부담이 dev 내내 따라옴.
- **기각 이유**: 메인 프로세스 변경이 잦은 초기 슬라이스(특히 Slice 2 OAuth, Slice 4 Gmail)에서 재시작 비용이 누적. 사용자의 "테스트 사이클 빠르게" 요구를 가장 직접적으로 해치는 선택.

### Alt 2: 브라우저 전용 SPA + IndexedDB로 개발, 나중에 백엔드 추가
- **장점**: 백엔드 없이 가장 단순.
- **단점**:
  - **데이터 계층 재작성** 필수 (IndexedDB → SQLite).
  - Gmail OAuth 클라이언트 시크릿을 브라우저에 두면 노출. 결국 백엔드 필요.
  - 첨부 파일을 IndexedDB Blob으로 다루면 Electron 포팅 시 파일시스템 모델로 재작성.
- **기각 이유**: 재작성 부담이 너무 크다. SQLite를 Node로 처음부터 쓰면 포팅 시 0줄 변경.

### Alt 3: Tauri 개발 모드 활용
- **장점**: Tauri는 자체적으로 빠른 dev 모드 제공.
- **단점**: ADR-0001에서 이미 기각된 프레임워크. 본 ADR의 컨텍스트 밖.
- **기각 이유**: 본 ADR의 범위 밖.

### Alt 4: Docker 컴포즈로 백엔드 + 프론트 통합 dev 환경
- **장점**: 환경 격리, 팀 협업 시 일관성.
- **단점**: 단독 개발 + macOS 단일 타깃이라 컨테이너 오버헤드만 발생. Mac에서 native SQLite가 더 빠름.
- **기각 이유**: 과잉 인프라.

## References

- [Vite Server Proxy](https://vitejs.dev/config/server-options.html#server-proxy)
- [Fastify TypeScript Setup](https://www.fastify.io/docs/latest/Reference/TypeScript/)
- [Electron contextBridge pattern](https://www.electronjs.org/docs/latest/api/context-bridge)

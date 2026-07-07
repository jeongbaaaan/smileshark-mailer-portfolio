# ADR-0012: 클라이언트 토폴로지 — 웹앱(관리) + 크롬 확장(Gmail) + 공유 로컬 API

- **Status**: Accepted
- **Date**: 2026-06-30
- **Deciders**: 개발자 (단독)
- **Tags**: architecture, ux, integration
- **Depends on**: [ADR-0011](0011-send-model-pivot-to-handoff.md)

## Context

ADR-0011이 발송을 "작성 보조(핸드오프)"로 전환하면서, **핸드오프를 어떤 그릇에 담을지**가 새 결정으로 떠올랐다.

핸드오프 전달 방식은 두 가지가 가능하다:
- **딥링크**: 웹앱에서 버튼 → Gmail 작성 URL(`?view=cm&...`)로 새 탭을 띄워 프리필. 본문은 **텍스트만**.
- **DOM 주입**: Gmail 페이지 안에서 작성창 DOM에 직접 값 주입. **리치 HTML도 가능**, 컨텍스트 전환 없음.

사용자 검토 결과 선호가 명확했다:
- 출발점이 **Gmail 그 자체**이길 원함 ("Gmail 들어가면 양식이 떠 있는" 느낌). 웹앱→Gmail 컨텍스트 전환을 싫어함.
- 동시에 고객·템플릿 **관리는 큰 화면에서** 편하게 하고 싶음.
- 이 프로젝트는 **실용 도구이자 포트폴리오** 양쪽 목적.

제약/자산:
- 이미 구현된 자산: Fastify API + SQLite + 고객/담당자/템플릿 CRUD 웹 UI(Slice 0~3). 버리고 싶지 않음.
- 단일 진실 원천(single source of truth)이 필요: 템플릿을 한 곳에서 고치면 양쪽에 반영돼야 함.

## Decision

**채택**: **역할을 분리한 2개 클라이언트가 1개 백엔드를 공유**한다.

```
            ┌──────────────────────┐
            │  SQLite (.data/)      │   단일 진실 원천
            └──────────▲───────────┘
                       │
            ┌──────────┴───────────┐
            │  Fastify API :3000    │   기존 백엔드 그대로 (+CORS)
            └────▲────────────▲─────┘
       fetch /api│            │fetch /api
       ┌─────────┴──┐  ┌──────┴───────────────────┐
       │ 웹앱 (관리) │  │ 크롬 확장 (Gmail 내 실행)   │
       │ 고객·템플릿  │  │ 템플릿·고객 골라 작성창 주입  │
       │ CRUD·편집   │  │ (DOM 주입 → 리치 HTML 가능)  │
       └────────────┘  └──────────────────────────┘
```

세부:
1. **웹앱 = 관리 콘솔.** 고객·담당자·템플릿·CC 프리셋 CRUD. 기존 React UI 재사용. 큰 화면 작업.
2. **크롬 확장 = Gmail 동반자.** Manifest V3 + content script로 mail.google.com에 패널 주입. 템플릿·고객 선택 → 변수 채움 → 작성창 DOM에 제목/본문/수신자/CC 주입. ADR-0011의 텍스트 기준을 넘어 **리치 HTML 주입까지 가능**.
3. **공유 백엔드.** 확장은 `http://localhost:3000/api/*`를 `fetch`로 호출. Fastify에 `chrome-extension://<id>` origin CORS 허용 추가.
4. **오프라인 캐시.** 확장은 받아온 템플릿·고객을 `chrome.storage`에 캐시해, 로컬 서버가 꺼져 있어도 최근 데이터로 동작.

**근거**:
- 사용자의 두 요구(관리는 큰 화면 / 실행은 Gmail 안)를 각 클라이언트가 정확히 충족.
- 이미 만든 백엔드·웹 UI를 **100% 재사용** — 폐기 0.
- 단일 SQLite가 진실 원천 → 양쪽 자동 동기화.
- DOM 주입이라 ADR-0011이 포기했던 리치 HTML이 부활(보너스).
- 포트폴리오: `SQLite ← API ← (관리 웹 + 브라우저 확장)` 풀스택 + 확장 개발 경험.

## Consequences

### Positive
- 관리/실행 관심사 분리가 자연스러움.
- 기존 코드 자산 보존.
- 리치 HTML 주입 가능.
- 확장이 캐시를 가지면 서버 의존을 부분적으로 완화.

### Negative / Trade-offs
- **로컬 서버 실행 의존.** 확장이 최신 데이터를 보려면 `localhost:3000`이 떠 있어야 함. 개인 도구론 수용 가능하나, 폴리시 위해 추후 자동실행(Electron 트레이/launchd) 필요.
- **Gmail DOM은 비공식·불안정.** 클래스명·구조가 예고 없이 바뀜 → 주입 셀렉터가 깨질 수 있음. 방어적 셀렉터 + 실패 시 graceful degrade 필요.
- **두 배포 단위.** 웹앱(로컬 서버) + 확장(언팩 로드 또는 스토어). 설치 절차가 늘어남.
- CORS·로컬 통신 설정 추가.

### Neutral / Follow-ups
- 확장 빌드는 별도 번들 설정 필요(Vite + CRX 플러그인 또는 별도 esbuild). 기존 Vite 설정과 분리 검토 — 후속 ADR 후보.
- 확장 ↔ 서버 통신 보안(로컬이지만 다른 페이지에서 호출 가능성) 검토.
- Gmail DOM 셀렉터 깨짐에 대비한 버전 감지/경고 UX.

## Alternatives Considered

### Alt 1: 딥링크 웹앱만 (확장 없음)
- **장점**: 가장 단순, 기존 코드 거의 그대로, 설치 불필요.
- **단점**: 출발점이 웹앱 → Gmail 컨텍스트 전환. 본문 텍스트 한정.
- **기각 이유**: 사용자가 "Gmail 한 곳에서 끝나는" 경험을 명시적으로 선호. 컨텍스트 전환 거부.

### Alt 2: 크롬 확장 단독 — chrome.storage에 데이터, 옵션 페이지에서 관리
- **장점**: 로컬 서버 불필요, 오프라인, 설치 단순, 단일 코드베이스.
- **단점**: 이미 만든 Fastify/SQLite 백엔드가 사장됨. 데이터가 브라우저에 묶임(`chrome.storage.sync`는 ~100KB 한계, 기기 간 동기화 제한). 관리 UI를 옵션 페이지로 옮기는 재작업.
- **기각 이유**: 만든 백엔드 자산 폐기 + 포트폴리오의 풀스택 서사 약화. 단, 서버 실행이 너무 번거로워지면 재고할 수 있는 현실적 대안으로 보류.

### Alt 3: Electron 데스크톱 앱에 Gmail을 BrowserView로 임베드
- **장점**: 서버·UI·Gmail을 한 앱에 통합, 자동실행 자연스러움.
- **단점**: Gmail을 임베드 웹뷰로 띄우는 것은 Google ToS·로그인 보안(임베디드 브라우저 로그인 차단) 리스크. 구현 무거움.
- **기각 이유**: 로그인 차단 리스크 + 과한 복잡도. 사용자는 평소 쓰는 Chrome의 Gmail을 그대로 쓰고 싶어 함.

### Alt 4: Gmail 애드온(Google Workspace Add-on, CardService)
- **장점**: Google 공식 확장 지점, DOM 깨짐 없음.
- **단점**: **Workspace 관리자 배포·승인 필요** — ADR-0011에서 막힌 바로 그 권한 문제 재현. 카드 UI 제약으로 작성창 본문 자유 주입 어려움.
- **기각 이유**: 관리자 권한 의존을 다시 끌어들임. 피벗의 목적과 모순.

## References

- [ADR-0011](0011-send-model-pivot-to-handoff.md) — 본 토폴로지가 구현하는 발송 모델
- [ADR-0006](0006-web-first-dev-strategy.md) — 공유 백엔드/클라이언트 분리 원칙의 연장선
- [Chrome Extensions Manifest V3](https://developer.chrome.com/docs/extensions/develop/migrate)
- [content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)

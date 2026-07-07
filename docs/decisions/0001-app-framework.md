# ADR-0001: 앱 프레임워크로 Electron 채택

- **Status**: Accepted
- **Date**: 2026-05-23
- **Deciders**: 개발자 (단독)
- **Tags**: architecture, framework

## Context

스마일샤크 Account Manager의 메일 자동화 도구를 **macOS 데스크톱 앱**으로 구현해야 한다.

핵심 제약:
- **단일 개발자, 본인 Mac에서만 사용** (배포/코드사이닝 부담 없음)
- 필요 능력: Gmail API 호출, 로컬 SQLite, HTML 리치텍스트 편집, 파일 첨부 다이얼로그, macOS Keychain 접근
- 개발 속도 우선 (포트폴리오 데모까지 최단 경로)
- 향후 팀 배포 가능성은 낮지만 완전히 닫혀있지는 않음

## Decision

**채택**: Electron + React + TypeScript

**근거**:
- Google이 공식 제공하는 `googleapis` (Node.js)가 Gmail API 라이브러리 중 가장 성숙. OAuth refresh, 첨부 multipart, 에러 처리 모두 라이브러리 처리.
- `keytar`로 macOS Keychain 접근 즉시 가능 (네이티브 모듈, 검증된 라이브러리).
- `better-sqlite3`로 동기식 SQLite 접근 (단일 사용자 환경에 최적).
- React + shadcn/ui로 데스크톱스러운 UI 구성 가능. TipTap 등 HTML 에디터 생태계가 React 우선.
- 혼자 쓰는 도구라 **번들 크기/메모리 사용량 단점은 비용으로 수용 가능**.

## Consequences

### Positive
- Gmail API, Keychain, SQLite, HTML 에디터 모두 npm 한 줄로 해결.
- IPC 기반 메인/렌더러 분리 구조는 보안(Node integration off)과 테스트 분리 모두에 유리.
- 개발 인력 1명 기준 가장 짧은 MVP 경로.

### Negative / Trade-offs
- 앱 번들 크기 ~150MB (Chromium 포함). 단독 사용자 환경이라 수용.
- RAM 사용량 ~200MB 수준. macOS에서는 무시 가능.
- 향후 팀 배포 시 코드사이닝 + notarization 비용 발생 (Apple Developer $99/년).

### Neutral / Follow-ups
- 팀 배포 결정 시 별도 ADR로 배포/사이닝 정책 정의.
- 메모리 누수 모니터링은 개발 중반 이후 점검.

## Alternatives Considered

### Alt 1: Tauri (Rust + 시스템 웹뷰)
- **장점**:
  - 앱 번들 ~10MB, RAM 사용량 매우 적음.
  - Rust 백엔드로 보안 모델 강력 (capability-based).
  - 네이티브 시스템 웹뷰 사용 → macOS UI 통합감 우수.
- **단점**:
  - Rust로 작성하는 Gmail API 클라이언트가 미성숙 (Google 공식 SDK 없음, 수동 REST 호출 필요).
  - OAuth 2.0 흐름, 토큰 refresh, multipart 첨부 모두 수동 구현 필요 → 개발 시간 3~4배 증가 예상.
  - 개발자가 Rust 경험 없음 → 학습 곡선 추가.
- **기각 이유**: 단독 개발 + 단기 MVP + 포트폴리오라는 컨텍스트에서 "번들 가벼움" 가치가 개발 시간 부담을 상쇄하지 못함. 메일 발송 도구의 본질 가치는 UX + 신뢰성이지 번들 크기가 아님.

### Alt 2: SwiftUI 네이티브
- **장점**:
  - 가장 Mac스러운 룩앤필.
  - Keychain, 파일시스템, 알림 등 macOS API 1급 접근.
  - 번들 가장 가벼움.
- **단점**:
  - Swift용 Gmail API 라이브러리는 GoogleAPIClientForREST가 있으나 ObjC 베이스 + 문서 빈약.
  - SwiftUI에서 사용 가능한 HTML 리치텍스트 에디터가 사실상 부재 (WKWebView로 TipTap 띄우면 결국 하이브리드).
  - 크로스플랫폼 닫힘 (Linux/Windows 확장 불가).
- **기각 이유**: HTML 에디터 부재가 결정타. 본 앱의 핵심 UX는 리치텍스트 편집인데, SwiftUI에서 이 영역의 생태계가 약함. 결국 WKWebView 하이브리드가 되면 Electron 대비 이점이 거의 사라짐.

### Alt 3: PWA (Progressive Web App)
- **장점**: 설치 부담 없음, 크로스 디바이스.
- **단점**:
  - macOS Keychain 접근 불가 → 토큰을 어디 저장할지 보안 문제.
  - 로컬 SQLite 직접 접근 불가 (IndexedDB만 가능, 백업/포팅 어려움).
  - 파일시스템 접근이 브라우저 권한에 묶여 첨부 UX 제약.
- **기각 이유**: 데이터 주권(고객 정보를 로컬 SQLite에 두기)과 토큰 보안(Keychain) 요건을 충족 불가.

### Alt 4: React Native macOS
- **장점**: RN 생태계 재활용.
- **단점**: macOS 타깃은 Microsoft가 메인테이닝하지만 활성도 낮음, 데스크톱 UX 패턴 미흡.
- **기각 이유**: 모바일 우선 프레임워크의 한계. 데스크톱 컨텍스트(메뉴바, 트레이, 다중 윈도우)를 다루기 불편.

## References

- [Electron Security Best Practices](https://www.electronjs.org/docs/latest/tutorial/security)
- [googleapis Node.js client](https://github.com/googleapis/google-api-nodejs-client)
- [Tauri vs Electron benchmark](https://github.com/Elanis/web-to-desktop-framework-comparison)

# ADR-0009: OAuth 콜백 호스트 — dev는 Fastify, prod(Electron)는 임시 loopback 서버

- **Status**: Superseded by [ADR-0011](0011-send-model-pivot-to-handoff.md)
- **Date**: 2026-05-23
- **Deciders**: 개발자 (단독)
- **Tags**: auth, architecture
- **Refines**: [ADR-0003](0003-gmail-api-oauth-keychain.md), [ADR-0006](0006-web-first-dev-strategy.md)

> **갱신 (2026-06-30)**: 발송 모델 피벗으로 OAuth 플로우 자체가 폐기되어 콜백 호스트 결정이 무효 — [ADR-0011](0011-send-model-pivot-to-handoff.md) 참조.

## Context

ADR-0003은 OAuth 2.0 **Loopback IP 흐름**을 채택했다. 사용자가 Google 동의 후 `http://127.0.0.1:<port>/callback?code=...&state=...`로 리다이렉트되며, **이 URL을 들을 HTTP 서버**가 필요하다.

이 콜백 서버를 어디에 둘 것인가:

- **dev (web-first, ADR-0006)**: Fastify 백엔드(:3000)가 이미 항상 떠 있다 → 자연스레 이걸 재사용 가능.
- **prod (Electron, Slice 8+)**: 백엔드 프로세스 자체가 없음 (Electron 메인 프로세스 내장). 매 OAuth 시도마다 임시 서버를 띄워야 함.

추가 제약:

- Google Cloud Console의 OAuth client에 **redirect URI를 사전 등록**해야 한다. Desktop app 타입은 `http://127.0.0.1`을 와일드카드 포트로 허용 (`http://127.0.0.1:*`). Web app 타입은 정확한 URI 명시 필요.
- CSRF 방어: `state` 파라미터 필수.
- PKCE: `code_verifier`를 인증 시작 ↔ 콜백 사이에 유지해야 함.

## Decision

**채택**: dev와 prod에서 **동일한 OAuth client(Desktop app 타입)**를 쓰되, 콜백 호스트 구현은 환경별로 분리.

| 단계 | 콜백 호스트 | 리다이렉트 URI |
|---|---|---|
| **dev** | Fastify(:3000)에 `/auth/google/callback` 라우트 | `http://127.0.0.1:3000/auth/google/callback` |
| **prod (Electron)** | `http.createServer()`로 매 인증마다 임시 서버 (랜덤 포트) | `http://127.0.0.1:<random_port>/callback` |

**구현 분기**:

- 공통 모듈: `AuthFlow` (start → 상태 저장 → URL 반환), `TokenExchange` (code → token).
- 환경별 어댑터:
  - `FastifyCallbackAdapter`: 일반 라우트 등록.
  - `EphemeralServerCallbackAdapter` (Slice 8): `await new Promise(resolve => http.createServer(...).listen(0, ...))`, 콜백 한 번 받으면 즉시 종료.
- **state + PKCE verifier 저장소**: dev는 메모리 Map (서버가 살아있는 동안), prod는 메모리 Map (임시 서버 라이프타임 동안). 둘 다 휘발성으로 충분.

**Google Cloud Console 설정**:
- OAuth client 타입: **Desktop app** (`http://127.0.0.1`을 모든 포트로 허용).
- 따라서 dev/prod에서 redirect URI 등록을 별도로 안 해도 됨 → 운영 부담 0.

## Consequences

### Positive
- dev에서는 별도 서버 띄울 필요 없이 Fastify가 처리 → Slice 2 구현 단순화.
- prod에서는 Electron 메인 프로세스가 자체 서버 띄우니 백엔드 의존성 없음.
- Desktop app 타입의 와일드카드 포트 허용 덕에 redirect URI 사전 등록 1회만으로 끝.
- state/verifier 저장이 메모리 Map이라 외부 의존성 없음 (Redis/DB 불필요).

### Negative / Trade-offs
- dev 단계에서 Fastify가 OAuth 콜백을 처리 → "백엔드는 API 전용"이라는 깔끔함이 약간 깨짐. 단, OAuth는 명확히 별도 라우트 그룹(`/auth/...`)으로 분리해 충돌 방지.
- prod에서 매 OAuth마다 임시 서버 띄우는 비용 발생 (수십 ms). 사용자 체감 없음.
- Fastify와 임시 서버 두 구현체 유지 비용. 어댑터 인터페이스가 좁아 비용 낮음.

### Neutral / Follow-ups
- prod에서 임시 서버 포트 충돌 시 fallback 정책: `:0`으로 랜덤 할당 → OS가 사용 가능한 포트 부여, 충돌 불가.
- 콜백 응답 HTML: "이 창은 닫아도 됩니다" + 자동 close 스크립트 + 메인 앱으로 포커스 복귀 안내.
- Workspace verification 요구 시 redirect URI 정책이 바뀔 수 있음 → 시점에 별도 ADR.

### Trade-off note: `window.open(authUrl)` 의 `noopener` 의도적 누락

콜백 페이지의 인라인 스크립트가 `window.close()`를 호출해서 사용자가 수동으로 탭을 닫지 않아도 되게 하려면, opener 창이 자식 창의 `window.opener`를 유지해야 한다. 즉 `noopener`를 지정하면 자동 close가 동작하지 않는다.

위험: opener 누락 시 자식 탭이 `window.opener.location`에 접근해 부모 탭을 임의 URL로 리다이렉트할 수 있는 reverse-tabnabbing 공격이 이론상 가능하다.

완화:
- 자식 탭은 우리가 만든 콜백 HTML(서버사이드 렌더)만 보여주고 외부 스크립트를 로드하지 않는다.
- 콜백 URL은 항상 `https://accounts.google.com/...` 만 허용 (`AuthChip`에서 클라이언트 측에도 스킴 검증 추가).
- 콜백 HTML의 인라인 스크립트는 `window.close()` 외 어떤 navigation도 하지 않는다.

수용 사유: dev 단계에서 자동 close UX 가치가 이론적 위험보다 크고, 외부 페이지 로드 경로가 없어 실재 공격면은 0에 가깝다. Slice 8(Electron) 전환 시 콜백을 외부 브라우저 대신 main 프로세스가 받게 되면 이 트레이드오프는 자동으로 해소된다.

## Alternatives Considered

### Alt 1: dev에서도 임시 서버 사용 (Fastify 미관여)
- **장점**: dev/prod 구현 단일화.
- **단점**:
  - 두 개의 서버가 동시에 떠 있어서 디버깅 혼란 (Fastify :3000 + 임시 :random).
  - dev에서 굳이 임시 서버 띄울 이유 없음 (Fastify가 이미 항상 떠 있음).
- **기각 이유**: dev 단계에서 추가 복잡도만 발생.

### Alt 2: Electron BrowserWindow의 `will-redirect` 이벤트로 콜백 가로채기 (서버 없이)
- **장점**: HTTP 서버 자체가 불필요.
- **단점**:
  - 동의 화면이 외부 브라우저가 아닌 Electron 창에서 열려야 함 → 사용자 기존 Google 세션 활용 불가, 새로 로그인.
  - Google이 native UA에서 OAuth 동의를 점진적으로 제한 중 (구 OOB 흐름과 유사 취급 우려).
  - 사용자 신뢰: 외부 브라우저로 여는 게 표준.
- **기각 이유**: UX 저하 + Google 정책 리스크.

### Alt 3: PKCE 없이 client_secret만으로 코드 교환
- **장점**: 흐름 단순화 (verifier/challenge 생성 불필요).
- **단점**:
  - Desktop app은 client_secret이 "공개된 시크릿"이라 PKCE 없으면 코드 인터셉트 공격 가능.
  - Google이 Desktop app에 PKCE를 권장.
- **기각 이유**: 보안 표준 위반.

### Alt 4: Web app 타입 OAuth client + 고정 도메인
- **장점**: 검증 절차가 더 보편화되어 있음.
- **단점**:
  - 데스크톱 앱에서 고정 도메인 호스팅 필요 (`https://app.smileshark.kr/oauth/callback` 등).
  - 인프라 추가 (도메인 + HTTPS 인증서 + 정적 페이지).
  - localhost 미허용 → loopback 흐름과 호환 안 됨.
- **기각 이유**: 데스크톱 1인 도구에 도메인 인프라 과잉.

## References

- [ADR-0003: Gmail API + OAuth](0003-gmail-api-oauth-keychain.md)
- [ADR-0006: Web-first dev strategy](0006-web-first-dev-strategy.md)
- [Google OAuth 2.0 for Desktop Apps - Loopback IP](https://developers.google.com/identity/protocols/oauth2/native-app#loopback)
- [RFC 8252 - OAuth 2.0 for Native Apps](https://datatracker.ietf.org/doc/html/rfc8252)
- [PKCE RFC 7636](https://datatracker.ietf.org/doc/html/rfc7636)

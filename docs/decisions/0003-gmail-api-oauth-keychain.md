# ADR-0003: Gmail API + OAuth 2.0 (loopback) + macOS Keychain 토큰 저장

- **Status**: Superseded by [ADR-0011](0011-send-model-pivot-to-handoff.md)
- **Date**: 2026-05-23
- **Deciders**: 개발자 (단독)
- **Tags**: security, integration, auth

> **갱신 (2026-06-30)**: 본 ADR이 회피하려던 제약(Workspace 관리자 권한)에 구현 단계에서 정면으로 막혔다. 조직이 서드파티 OAuth 앱의 API 접근을 차단해 `gmail.send` 동의가 불가. 발송 모델을 "작성 보조(핸드오프)"로 전환 — [ADR-0011](0011-send-model-pivot-to-handoff.md) 참조.

## Context

스마일샤크 Google **Workspace** 계정(jb.jang@smileshark.kr)에서 메일을 발송한다.

요구사항:
- HTML 본문, 다수 첨부, CC, 수신자별 개별 발송 지원
- OAuth 토큰을 안전하게 보관 (코드/평문 파일에 절대 노출 금지)
- Workspace 관리자 설정 변경 없이 본인 계정만으로 동작 (현재 도메인 위임 등 관리자 권한 없음)
- 향후 메일 검색, 라벨, 첨부 다운로드 등 확장 여지

## Decision

**채택**:
1. **메일 발송 채널**: Gmail API (REST, scope `https://www.googleapis.com/auth/gmail.send` + 향후 확장 시 `gmail.modify`).
2. **인증 방식**: OAuth 2.0 **Loopback IP 흐름** (Installed App). 브라우저로 Google 동의 화면 열고 `http://127.0.0.1:<random_port>/callback`으로 코드 수신.
3. **토큰 저장**: `keytar` 라이브러리를 통한 **macOS Keychain** (service: `smileshark-mailer`, account: 사용자 이메일).
4. **클라이언트 시크릿**: 데스크톱 OAuth 클라이언트(PKCE 사용). 시크릿이 앱 번들에 포함되지만 Google 가이드라인상 데스크톱 앱은 이를 "공개된 시크릿"으로 간주.

**근거**:
- Gmail API는 첨부, threading, draft, HTML 본문 모두 지원. SMTP보다 기능 풍부.
- OAuth 2.0은 비밀번호를 코드에 두지 않는 표준 방식. Workspace 정책상 앱 비밀번호가 비활성화되는 경우 대안 없음.
- Keychain은 macOS가 제공하는 표준 시크릿 저장소. 사용자 로그인 세션에 묶이고 다른 앱 접근 시 명시 권한 필요.
- Loopback 흐름은 Google이 데스크톱 앱에 권장하는 흐름 (OOB는 deprecated).

## Consequences

### Positive
- 비밀번호를 다루지 않음 → 자격증명 유출 표면 최소.
- refresh token으로 장기 인증 유지, 사용자 재로그인 빈도 낮음.
- Keychain은 macOS 표준 → 운영체제가 보안을 책임.
- Gmail API의 `users.messages.send`는 첨부+CC+HTML+발신자 별명까지 한 호출로 처리.

### Negative / Trade-offs
- 클라이언트 시크릿이 앱 번들에 포함됨 (데스크톱 OAuth의 본질적 한계). PKCE로 인가 코드 인터셉트 공격 완화.
- 토큰 만료/취소 시 사용자에게 재인증 UX 제공 필요.
- Gmail API quota: 사용자당 일 1,000,000,000 quota units. 메일 1통 발송 = 100 units → 실질 무제한이나 quota 초과 처리 코드 필요.

### Neutral / Follow-ups
- Google Cloud Console에서 OAuth 동의 화면(consent screen)을 **External** 타입 + **Testing 모드**로 시작. 본인 이메일만 테스트 사용자로 등록.
- 향후 팀 배포 시 동의 화면을 Production으로 승격 (Google 검증 절차 필요, 별도 ADR).
- 토큰 갱신 실패 감지 + 재인증 UI는 메인 프로세스의 인증 매니저에서 통합 처리.

## Alternatives Considered

### Alt 1: SMTP + Gmail 앱 비밀번호
- **장점**: 구현이 단순. nodemailer 한 줄.
- **단점**:
  - Workspace 관리자가 앱 비밀번호를 **금지**한 경우 즉시 동작 중단.
  - 비밀번호 기반이라 토큰 회수 단위가 거칠다(전부 또는 전무).
  - Gmail API의 풍부한 기능(라벨, threading, draft 관리) 사용 불가.
  - "보낸편지함"에 표시되지만 메타데이터가 빈약함.
- **기각 이유**: 회사 정책 변동에 취약 + 확장성 부재. 포트폴리오 관점에서도 "OAuth 구현했다"가 "SMTP password 박았다"보다 가치 있음.

### Alt 2: Workspace 서비스 계정 + Domain-Wide Delegation
- **장점**: 사용자 동의 없이 메일 발송, 자동화에 최적.
- **단점**:
  - **Workspace 관리자 권한 필요** (현재 보유 안함).
  - 서비스 계정 키 파일(JSON)을 안전하게 보관해야 하는 추가 부담.
  - 단일 사용자가 자기 메일 보내는 용도엔 권한 과잉.
- **기각 이유**: 관리자 권한 미보유 + 권한 과잉.

### Alt 3: 토큰을 암호화된 파일에 저장
- **장점**: Keychain 의존성 제거, 크로스플랫폼 일관성.
- **단점**:
  - 암호화 키를 어디 둘 것인가의 닭-달걀 문제.
  - 사용자 입력 마스터 패스워드 방식은 UX 마찰.
  - 결국 OS 시크릿 저장소(Keychain/Credential Manager)를 쓰는 게 정공법.
- **기각 이유**: macOS 단독 타깃이므로 Keychain이 최적. 크로스플랫폼은 현 범위 밖.

### Alt 4: 토큰을 평문 JSON으로 저장 (~/.config/...)
- **장점**: 구현 가장 쉬움.
- **단점**: 토큰 평문이 디스크에 노출. 다른 프로세스가 파일 읽으면 메일 전송 권한 탈취.
- **기각 이유**: 보안상 부적격. 포트폴리오 가치도 손상.

### Alt 5: Gmail OAuth `out-of-band` (OOB) 흐름
- **장점**: 과거에 데스크톱 앱 표준이었음.
- **단점**: **Google이 2022년 deprecated**. 신규 클라이언트는 사용 불가.
- **기각 이유**: deprecated된 표준 채택 불가.

## References

- [Google OAuth 2.0 for Desktop Apps](https://developers.google.com/identity/protocols/oauth2/native-app)
- [Gmail API users.messages.send](https://developers.google.com/gmail/api/reference/rest/v1/users.messages/send)
- [keytar (Node.js Keychain wrapper)](https://github.com/atom/node-keytar)
- [PKCE RFC 7636](https://datatracker.ietf.org/doc/html/rfc7636)

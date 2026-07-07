# ADR-0007: Gmail OAuth scope 정책 — minimal scope + opt-in 확장

- **Status**: Superseded by [ADR-0011](0011-send-model-pivot-to-handoff.md)
- **Date**: 2026-05-23
- **Deciders**: 개발자 (단독)
- **Tags**: security, auth, privacy
- **Refines**: [ADR-0003](0003-gmail-api-oauth-keychain.md)

> **갱신 (2026-06-30)**: 발송 모델 피벗으로 Gmail API·OAuth 자체가 폐기되어 scope 정책이 무효 — [ADR-0011](0011-send-model-pivot-to-handoff.md) 참조.

## Context

ADR-0003에서 Gmail API + OAuth 2.0 채택을 결정했지만 **구체적으로 어떤 scope를 요청할지는 명시하지 않았다**. Google은 OAuth scope를 "민감도"에 따라 분류하며, scope가 넓을수록 다음 비용이 커진다:

- 사용자 동의 화면에서 "위험해 보이는" 권한 목록이 길어짐 → 거부율 증가.
- Google이 요구하는 **앱 검증(verification)** 의무 수준이 올라감 (External 배포 시).
- 토큰 유출 시 영향 범위 확대.

본 앱이 실제로 수행해야 하는 동작:

1. **발송**: 고객사별 개별 메일 발송 (HTML 본문 + 첨부 + CC).
2. **답장 추적**: 보낸 메일의 스레드에 고객 답장이 왔는지 주기적으로 확인. 본문 표시는 선택.
3. **사용자 식별**: 로그인된 계정이 누구인지 UI에 표시 (`jb.jang@smileshark.kr`).
4. *(미래 가능성)* 라벨 정리, draft 저장, 메일 검색.

요구사항:
- 현재 기능만으로 **최소 scope**를 요청한다.
- 미래 기능은 그 시점에 별도 동의 트리거로 **incremental authorization**.
- Workspace 정책상 Internal 앱이라 verification 부담은 낮지만, 그래도 최소 권한 원칙(PoLP)을 지킨다.

## Decision

**채택**: 초기 동의에서 다음 4개 scope만 요청한다.

| Scope | 용도 | 민감도 |
|---|---|---|
| `https://www.googleapis.com/auth/gmail.send` | 메일 발송 | **Restricted** |
| `https://www.googleapis.com/auth/gmail.readonly` | 답장 스레드 폴링 | **Restricted** |
| `openid` | OIDC 표준 식별 | Public |
| `email` | 로그인 계정 이메일 표시 | Basic |

**근거**:
- `gmail.send`는 발송 기능의 직접적 필수. 더 넓은 `gmail.modify`나 `https://mail.google.com/`(전체 접근)는 필요 없음.
- `gmail.readonly`는 **메일 본문/첨부도 읽을 수 있지만**, 답장 추적의 최소 단위로 Google이 제공하는 가장 좁은 read scope. `gmail.metadata`(헤더만)는 thread polling을 지원하지만 본문 미리보기에 본문 일부가 필요하면 부족.
- `openid email`은 ID token으로 한 번에 이메일 확인 → 별도 `userinfo` 호출 절약.
- `gmail.labels`, `gmail.compose`(draft)는 **요구되는 시점에 incremental authorization**으로 추가 (Google OAuth 표준 패턴).

## Consequences

### Positive
- 동의 화면에서 보이는 권한이 명확하고 짧음 → 사용자 신뢰 향상.
- 토큰 유출 시 가능한 행위가 발송 + 읽기로 한정 (라벨 변경, 메일 삭제 등 차단).
- Workspace 보안 감사 시 정당화 쉬움 ("send + readonly만 보유").

### Negative / Trade-offs
- `gmail.readonly`는 **메일 본문 전체 읽기 권한**이라 Google이 "Restricted" 분류. 답장 헤더만 보고 싶다면 `gmail.metadata`로 좁힐 수 있음 → 본문 미리보기를 포기할지 검토 필요. **현재는 readonly 채택**, 답장 추적 UI 설계 후 metadata로 다운그레이드 가능 (별도 ADR).
- 라벨/draft를 쓰는 기능을 추가하려면 incremental authorization UX 필요 (재동의 다이얼로그). 초기에 한 번에 받는 것보다 마찰 큼.

### Neutral / Follow-ups
- 답장 추적 구현 후 `gmail.metadata`로 충분한지 재평가. 충분하면 ADR-0007a로 scope 축소.
- 첨부 다운로드 기능(고객 답장의 첨부)을 추가하려면 `gmail.readonly` 그대로 사용 가능.
- Service Account + Domain-Wide Delegation 채택 시 scope 정책은 별도 (Workspace 관리자가 사전 승인).

## Alternatives Considered

### Alt 1: `https://mail.google.com/` 단일 full-access scope
- **장점**: scope 1개로 모든 기능 커버. incremental authorization 불필요.
- **단점**:
  - "전체 메일 접근" 권한 → 동의 화면에서 위험해 보임.
  - Google verification 강제 발동 (External 배포 시).
  - 토큰 유출 시 메일 영구 삭제까지 가능 → 피해 범위 최대.
- **기각 이유**: 최소 권한 원칙 위반. 포트폴리오 가치도 손상 ("권한 욕심").

### Alt 2: `gmail.modify` (send + read + label, no delete)
- **장점**: 향후 라벨/draft 기능까지 한 번에 커버.
- **단점**:
  - 현재 라벨/draft 요구 없음 → YAGNI.
  - delete만 빠진 거지 read+modify는 여전히 Restricted.
- **기각 이유**: 미래의 가능성 때문에 현재 scope를 부풀리는 안티패턴. 필요 시점에 incremental authorization으로 추가.

### Alt 3: `gmail.send` + `gmail.metadata` (답장 헤더만)
- **장점**: 본문 접근 권한 없음 → 가장 안전.
- **단점**:
  - 답장 본문 미리보기 UI 제공 불가 → 사용자가 Gmail 직접 열어야 함.
  - 첨부 다운로드 기능 차단.
- **기각 이유**: 답장 본문 일부라도 앱 내에서 보고 싶다는 1차 요구사항과 충돌. 단, 본문 미리보기를 포기하면 향후 다운그레이드 카드로 보존.

### Alt 4: `gmail.send`만 (답장 추적 포기)
- **장점**: 가장 최소. verification 절차 가장 가벼움.
- **단점**: 답장 추적 기능 자체가 불가능.
- **기각 이유**: 사용자 요구사항에서 답장 추적이 명시적으로 포함됨.

## References

- [Gmail API Scopes](https://developers.google.com/gmail/api/auth/scopes)
- [Google OAuth 2.0 Restricted Scopes](https://support.google.com/cloud/answer/9110914)
- [Incremental Authorization](https://developers.google.com/identity/protocols/oauth2/web-server#incrementalAuth)
- [OAuth 2.0 Principle of Least Privilege](https://datatracker.ietf.org/doc/html/rfc6749#section-1.3.3)

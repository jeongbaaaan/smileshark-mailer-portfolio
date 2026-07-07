# ADR-0011: 발송 모델 피벗 — Gmail API 직접 발송 → "작성 보조(핸드오프)"

- **Status**: Accepted
- **Date**: 2026-06-30
- **Deciders**: 개발자 (단독)
- **Tags**: architecture, integration, security, ux, pivot
- **Supersedes**: [ADR-0003](0003-gmail-api-oauth-keychain.md), [ADR-0005](0005-per-recipient-individual-sends.md)
- **Affects**: [ADR-0007](0007-gmail-oauth-scope-policy.md), [ADR-0008](0008-token-storage-dev-prod-split.md), [ADR-0009](0009-oauth-callback-host.md) — 모두 Gmail API 인증 plumbing이므로 본 ADR로 함께 무효화

## Context

ADR-0003은 발송 채널로 **Gmail API + OAuth 2.0**를 채택했고, 그 Context(line 15)에 이미 "Workspace 관리자 설정 변경 없이 본인 계정만으로 동작"을 요구사항으로 명시했다. 구현 단계(Slice 2에서 OAuth 토큰 저장까지 완료)에 이르러 이 가정이 **깨졌다**.

발생한 사실:

- 스마일샤크 Google Workspace는 **관리자가 서드파티 OAuth 앱의 API 접근을 조직 차원에서 차단**해 두었다. 검증되지 않은 개인 OAuth 클라이언트는 `gmail.send` 같은 민감 scope에 대해 동의 화면 자체가 막힌다.
- 본인은 **Workspace 관리자 권한이 없어** 이 정책을 변경하거나 앱을 허용 목록에 올릴 수 없다.
- 결과적으로 ADR-0003이 회피하려 했던 바로 그 제약(관리자 권한 의존)에 정면으로 부딪혔다.

또한 사용 패턴 재분석 결과, 원래 1순위 가치로 잡았던 **"다수 수신자 동시 개별 발송(mail merge)"은 실제 워크플로우가 아니었다.** 실제 패턴은 *공통 폼을 한 명씩, 회사명·담당자명·이슈만 바꿔 보내는 1:1 반복*이다. 본문도 **리치 HTML이 필수가 아니라 정돈된 텍스트면 충분**하다.

재평가가 필요한 질문: 관리자 권한 없이, 본인 Gmail에서 정상적으로 나가는 메일을, 반복 입력 없이 보내려면?

요구사항(갱신):
- Workspace 관리자 권한·정책 변경 **불필요**
- 발송은 **본인 Gmail 계정에서** 나가야 함 (보낸편지함·답장 스레드 유지)
- 고객 DB·템플릿 기반으로 수신자·제목·본문을 **자동 채움** (반복 입력 제거)
- 토큰·시크릿 보관 부담 최소화

## Decision

**채택**: 앱은 메일을 **직접 발송하지 않는다.** 대신 고객 DB·템플릿으로 메일 내용을 렌더링한 뒤, **사용자의 Gmail 작성창을 미리 채워서 띄워주는 "작성 보조(compose handoff)" 모델**로 전환한다. 실제 발송 버튼은 Gmail이 누른다.

세부:
1. **발송 주체 = 사용자의 Gmail.** 앱은 받는사람·CC·제목·본문을 만들어 Gmail 작성창에 전달할 뿐, SMTP/API 호출을 하지 않는다.
2. **인증 불필요.** Google API를 호출하지 않으므로 OAuth·토큰·시크릿이 전부 사라진다. 사용자는 브라우저에서 평소처럼 Gmail에 로그인되어 있기만 하면 된다.
3. **본문 포맷 = 텍스트 기준.** 리치 HTML은 핸드오프 전달 방식에 따라 가능 여부가 갈리며(ADR-0012 참조), MVP 기준은 텍스트다.
4. **발송 이력 = 수동 로그.** 앱이 발송 주체가 아니므로 Gmail message ID를 알 수 없다. "보냄 표시"를 사용자가 누르면 메타데이터만 `send_history`에 기록한다(선택 기능).

**근거**:
- 막힌 문(관리자 정책)을 **우회**한다. API를 안 쓰므로 조직 정책의 영향권 밖이다.
- 발송이 본인 Gmail에서 나가므로 **보낸편지함·답장 스레드 단절이 없다** — 관계 중심 AM 업무에 결정적.
- OAuth/토큰/Keychain 인프라가 통째로 사라져 **공격 표면과 유지보수 부담이 급감**한다.
- 실제 1:1 워크플로우에 정확히 맞는다. 안 쓰는 mail-merge 엔진(ADR-0005)을 제거해 스코프가 줄어든다.
- "그냥 Gmail 쓰면 되잖아"라는 자기검증 질문에 답한다: **여전히 Gmail로 보내되**, 수신자·CC·폼 반복 입력과 ChatGPT 복붙 왕복을 자동화한다.

## Consequences

### Positive
- Workspace 관리자 권한·정책 변경 의존성 **완전 제거**.
- 비밀 정보(토큰·클라이언트 시크릿) 보관 자체가 없어짐 → 보안 결정(ADR-0007/0008/0009) 일괄 폐기.
- 보낸편지함·답장 스레드가 자연스럽게 Gmail에 남음.
- 구현 스코프 축소: GmailClient·mimeBuilder·배치 발송·재시도·OAuth 플로우 모두 불필요.
- 포트폴리오 서사 강화: "조직 제약 발견 → 가정 재평가 → 아키텍처 피벗"의 의사결정 기록.

### Negative / Trade-offs
- **첨부 자동화 상실.** 핸드오프는 파일을 작성창에 미리 붙일 수 없다. 첨부는 사용자가 Gmail에서 수동으로 넣어야 한다(앱은 리마인드만). — 별도 후속 검토.
- **리치 HTML은 전달 방식 의존.** 딥링크 URL은 텍스트만 가능. (확장 DOM 주입 시 HTML 가능 — ADR-0012)
- **발송 결과 추적 불가.** message ID·성공/실패를 앱이 모름 → 이력은 "수동 보냄 표시" 수준으로 격하.
- 이미 구현된 OAuth 코드(Slice 2)는 일상 경로에서 은퇴 — 단, 포트폴리오 자산으로 git 이력에 보존(OAuth 2.0 + PKCE + AES-GCM 구현 경험).

### Neutral / Follow-ups
- 첨부가 매번 필수로 판명되면 별도 ADR로 대안 검토(예: 확장에서 drag-and-drop 보조, 클립보드 파일 등).
- 향후 본인이 Workspace 관리자 권한을 얻거나 별도 발신 도메인을 확보하면 "직접 발송(SES/Gmail API)"을 **옵션 채널**로 재도입 가능. 그때 본 ADR을 superseding하는 새 ADR 작성.

## Alternatives Considered

### Alt 1: ADR-0003 유지 — Gmail API 직접 발송 강행
- **장점**: 가장 풍부한 기능(첨부·threading·리치 HTML), 발송 결과 정확 추적.
- **단점**: **관리자 정책으로 차단됨.** 본인 권한으로 해제 불가. 진행 자체가 불가능.
- **기각 이유**: 기술 선호가 아니라 **물리적으로 막힘**. 이 ADR의 출발점.

### Alt 2: AWS SES로 발송 채널 전환
- **장점**: 스마일샤크가 AWS MSP라 서사 적합. OAuth 불필요. 저렴. 발송 결과 추적 가능.
- **단점**:
  - 발송이 SES에서 나가 **본인 Gmail 보낸편지함에 안 남음** → 답장/스레드 단절.
  - 도메인 SPF/DKIM 인증 + 샌드박스 해제 필요.
  - 관계 중심 1:1 AM 업무에서 "내 메일함 밖에서 나가는 메일"은 후속 관리가 단절됨.
- **기각 이유**: 보낸편지함·답장 단절이 본 워크플로우에 치명적. 단, 향후 옵션 채널 후보로 보류(Follow-up).

### Alt 3: Gmail SMTP + 앱 비밀번호
- **장점**: 기존 Gmail 계정 그대로, 보낸편지함에 남음, 구현 단순.
- **단점**: Workspace가 **앱 비밀번호/SMTP도 정책으로 차단**하는 경우가 많고(현 조직이 OAuth를 막은 정황상 가능성 높음), 2FA 의존.
- **기각 이유**: API를 막은 조직이 SMTP를 열어둘 보장이 없음. 같은 정책 리스크.

### Alt 4: Apple Mail 자동화 (AppleScript)
- **장점**: 진짜 본인 메일 클라이언트에서 발송.
- **단점**: macOS 종속, AppleScript 불안정, HTML/첨부 제어 까다로움, 사용자가 현재 "Apple Mail이 불편"하다고 명시한 출발점.
- **기각 이유**: 사용자가 회피하려는 바로 그 도구. 신뢰성도 낮음.

### Alt 5: 아무것도 안 함 — "그냥 Gmail + ChatGPT"
- **장점**: 새 코드 0줄. 이미 가능.
- **단점**: 수신자·CC 반복 입력, 고객 정보 매번 검색, 폼 복붙, ChatGPT 왕복이 그대로 남음. 고객 DB·템플릿이라는 이미 만든 자산이 사장됨.
- **기각 이유**: 핸드오프 모델이 정확히 이 반복 노동을 자동화하면서도 "Gmail로 보낸다"는 장점은 유지. 만든 것을 살림.

## References

- [ADR-0003](0003-gmail-api-oauth-keychain.md) — 본 ADR이 superseding하는 원 결정
- [ADR-0005](0005-per-recipient-individual-sends.md) — 함께 폐기되는 mail-merge 발송 전략
- [ADR-0012](0012-client-topology-web-and-extension.md) — 핸드오프를 구현하는 클라이언트 토폴로지
- [Gmail compose URL parameters](https://support.google.com/mail/answer/2819488) (작성창 프리필)

# ADR-0005: 다수 수신자 메일 발송은 N회 개별 호출 + 순차 발송 + 부분 실패 추적

- **Status**: Superseded by [ADR-0011](0011-send-model-pivot-to-handoff.md)
- **Date**: 2026-05-23
- **Deciders**: 개발자 (단독)
- **Tags**: integration, ux, reliability

> **갱신 (2026-06-30)**: 사용 패턴 재분석 결과 "다수 수신자 동시 개별 발송(mail merge)"은 실제 워크플로우가 아니었다(실제는 1:1 반복). 발송 모델 피벗으로 N회 배치 발송·재시도 엔진 전체가 폐기됨 — [ADR-0011](0011-send-model-pivot-to-handoff.md) 참조.

## Context

분석된 워크플로우: 미팅에 클라이언트 5명이 들어왔으면 5명에게 **각자의 이름이 들어간 개별 메일**을 보낸다. 같은 본문이 아니라 인사말이 다르다 (예: "이지인님,", "김철수님,"). 사내 팀은 **CC**로 동일하게 들어간다.

요구사항:
- 한 번의 발송 액션 → 수신자 N명에게 N개의 다른 본문 메일 발송
- 일부 수신자 실패 시 나머지는 발송 계속 + 실패 목록 사용자에게 표시 + 재시도 가능
- Gmail API rate limit (250 quota units/user/second) 안에서 동작
- 발송 이력에 **수신자별 개별 레코드** 저장 (성공/실패 추적 가능해야 함)

## Decision

**채택**: **N개의 독립적 `users.messages.send` API 호출을 순차적으로 실행 + 호출 사이에 50ms 지연 + 호출별 try/catch + 결과를 SendHistory에 1행씩 저장**.

세부 정책:
- 각 호출 = 1명에게 1통 (TO 한 명, CC 고정 팀)
- 호출 간 **50ms 지연**으로 rate limit 안전 마진 확보 (실측 후 조정 가능)
- 실패 시 **최대 2회 자동 재시도** (지수 백오프 1s → 3s). 그래도 실패면 SendHistory에 `status='failed'` + `error_message` 기록.
- 전체 N명 발송 완료 후 UI에 결과 요약: `5명 중 4명 성공, 1명 실패 (이지인 — 401 인증 만료)`
- 실패 수신자만 골라 재시도하는 버튼 제공.

**근거**:
- Gmail API는 동일 본문 다수 수신자엔 한 번에 보낼 수 있지만, **본문이 다른 N개 메일은 N번 호출이 정공법**. multipart batch endpoint는 단일 요청으로 묶을 수는 있지만 메시지별 응답 분리/에러 처리 복잡도가 더 큼.
- 순차 실행 + 50ms 지연 = 초당 ~20건 = quota 안전권 (제한은 초당 ~25건 환산).
- 1행 = 1수신자 모델은 SendHistory 쿼리가 자연스럽다 (`SELECT * WHERE contact_id = ?`).

## Consequences

### Positive
- 한 명 실패해도 나머지는 발송 완료 → 사용자 입장에서 "다시 다 보내기" 부담 없음.
- 발송 이력의 단위가 명확 (수신자 1명 = 레코드 1개 = Gmail message ID 1개).
- 재시도 로직이 단순 (실패 레코드만 다시 큐에 넣음).

### Negative / Trade-offs
- 5명 발송에 ~5 × (네트워크 RTT + 50ms) ≈ 1~2초 소요. 사용자 체감 진행률 표시 필요.
- 호출 도중 사용자가 앱을 닫으면 일부만 발송된 상태가 됨 → 발송 시작 시 모달로 "발송 중, 닫지 마세요" 표시 + ESC/⌘W 차단.
- 동일 메시지 ID 추적 못 함 (Gmail의 자체 batch에서 가능했을 수 있는 일괄 라벨링 등은 후처리로 해결).

### Neutral / Follow-ups
- 50ms 간격은 실측 후 튜닝.
- 발송 중 취소 기능은 v2에서 검토 (현 MVP는 시작하면 N건 끝까지 진행).
- 대량 발송(50명+) 시나리오가 생기면 Worker thread + 진행률 IPC로 별도 ADR.

## Alternatives Considered

### Alt 1: 단일 메일에 모든 수신자를 TO에
- **장점**: API 호출 1번, 가장 단순.
- **단점**:
  - **인사말 개인화 불가** (모든 사람이 같은 본문을 받음 → "이지인님" 인사말이 다른 4명에게도 노출).
  - 수신자끼리 서로의 이메일 주소가 보임 → B2B 매너 위반.
- **기각 이유**: 본 워크플로우의 핵심 가치(개인화)를 정면으로 부정.

### Alt 2: 단일 메일에 TO=발신자 본인 + BCC=모든 수신자
- **장점**: API 호출 1번, 수신자 간 주소 비노출.
- **단점**:
  - 여전히 본문 개인화 불가.
  - BCC 메일은 스팸 필터에 잡힐 확률 ↑.
  - 수신자 입장에서 "나에게 보낸 게 맞나?" 의심.
- **기각 이유**: BCC 트릭은 메일링 매너상 비추.

### Alt 3: Gmail batch HTTP 엔드포인트 (multipart/mixed)
- **장점**: 1 HTTP 요청으로 N개 메시지 묶음 전송.
- **단점**:
  - **Google이 2025년 batch endpoint를 deprecated** (HTTP/1.1 multipart 방식이 HTTP/2 시대에 부적합하다고 명시).
  - 부분 실패 응답 파싱이 복잡 (메시지 ID와 응답 매칭 수동).
- **기각 이유**: deprecated된 표준 + 복잡도 대비 이득 미미.

### Alt 4: 병렬 발송 (Promise.all로 N개 동시 호출)
- **장점**: 발송 시간 단축 (5명 = 1 RTT).
- **단점**:
  - Rate limit 초과 위험 증가 (특히 메일 1개당 첨부 multipart 크기 큰 경우).
  - 부분 실패 시 어느 호출이 어느 수신자였는지 매칭 코드 추가.
  - 5명 메일 발송이 0.5초 vs 2초의 차이 → 사용자 체감 무의미.
- **기각 이유**: 안정성 손실 대비 이득 미미. 향후 수십 명 발송 요건이 생기면 재검토 (그땐 Worker thread).

### Alt 5: Google Apps Script 메일 머지
- **장점**: Google 생태계 내장, Sheets 연동 쉬움.
- **단점**:
  - 데스크톱 앱 컨텍스트 밖. 외부 의존성.
  - Apps Script 호출당 quota는 더 빡빡 (일 1500건).
  - 디버깅/배포 흐름이 본 앱과 분리됨.
- **기각 이유**: 본 앱은 self-contained 데스크톱 도구. 외부 스크립트 의존 회피.

## References

- [Gmail API quota limits](https://developers.google.com/gmail/api/reference/quota)
- [Gmail API batch endpoint deprecation notice](https://workspaceupdates.googleblog.com/2025/03/) (참고)
- [users.messages.send](https://developers.google.com/gmail/api/reference/rest/v1/users.messages/send)

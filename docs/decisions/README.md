# Architecture Decision Records

이 디렉토리는 SmileShark Mailer의 기술/설계 의사결정을 시간순으로 기록한다.

각 ADR은 한 번의 비자명한 결정을 다룬다. 결정이 바뀌면 새 ADR을 만들고 원본의 Status를 `Superseded`로 업데이트한다 (원본은 삭제하지 않는다).

## Index

| # | Title | Status | Date |
|---|-------|--------|------|
| [0000](0000-template.md) | ADR Template | — | — |
| [0001](0001-app-framework.md) | 앱 프레임워크로 Electron 채택 | Accepted | 2026-05-23 |
| [0002](0002-sqlite-customer-db.md) | 고객 DB로 SQLite (better-sqlite3) 채택 | Accepted | 2026-05-23 |
| [0003](0003-gmail-api-oauth-keychain.md) | Gmail API + OAuth 2.0 + macOS Keychain | ~~Superseded by 0011~~ | 2026-05-23 |
| [0004](0004-tiptap-editor.md) | HTML 리치텍스트 에디터로 TipTap 채택 | Accepted | 2026-05-23 |
| [0005](0005-per-recipient-individual-sends.md) | 다수 수신자 N회 개별 발송 + 부분 실패 추적 | ~~Superseded by 0011~~ | 2026-05-23 |
| [0006](0006-web-first-dev-strategy.md) | 웹 우선 개발 — Fastify + Vite, 마지막에 Electron 래핑 | Accepted | 2026-05-23 |
| [0007](0007-gmail-oauth-scope-policy.md) | Gmail OAuth scope 정책 — minimal scope + opt-in 확장 | ~~Superseded by 0011~~ | 2026-05-23 |
| [0008](0008-token-storage-dev-prod-split.md) | OAuth 토큰 저장 — dev AES-GCM 파일, prod Keychain | ~~Superseded by 0011~~ | 2026-05-23 |
| [0009](0009-oauth-callback-host.md) | OAuth 콜백 호스트 — dev Fastify, prod 임시 loopback 서버 | ~~Superseded by 0011~~ | 2026-05-23 |
| [0010](0010-template-html-storage.md) | 템플릿 본문 저장 포맷 — HTML 단독 (TipTap JSON 미저장) | Accepted | 2026-05-23 |
| [0011](0011-send-model-pivot-to-handoff.md) | 발송 모델 피벗 — 직접 발송 → 작성 보조(핸드오프) | Accepted | 2026-06-30 |
| [0012](0012-client-topology-web-and-extension.md) | 클라이언트 토폴로지 — 웹앱(관리) + 크롬 확장(Gmail) + 공유 API | Accepted | 2026-06-30 |
| [0013](0013-template-stage-grouping-no-pipeline.md) | 템플릿 생애주기 단계 그룹화, 파이프라인 추적 비범위 | ~~Superseded by 0014~~ | 2026-06-30 |
| [0014](0014-personal-pipeline-stage-on-customer.md) | 개인용 파이프라인 — 고객사에 단계 부여(딜 엔티티 없음) | Accepted | 2026-06-30 |
| [0015](0015-supabase-postgres-hosted-db.md) | DB를 로컬 SQLite → Supabase(Postgres) 호스팅으로 이전 | Accepted | 2026-07-01 |

<!-- 새 ADR 추가 시 위 표에 한 줄씩 추가 -->

## 작성 규칙

1. 파일명: `NNNN-kebab-case-title.md` (NNNN은 0001부터 4자리)
2. 템플릿: [`0000-template.md`](0000-template.md) 복사 후 작성
3. 한 ADR = 한 결정. 결정을 묶지 마라.
4. `Alternatives Considered` 섹션은 절대 비우지 마라 — 포트폴리오 가치의 핵심이다.
5. 결정이 번복되면 새 ADR + 원본 Status 업데이트 + 이 Index 갱신.

## 어떤 결정을 ADR로 남기는가

- 라이브러리/프레임워크 선택 (예: Electron vs Tauri)
- 데이터 모델의 핵심 결정 (예: Customer-Contact 1:N 분리)
- 보안 관련 결정 (예: OAuth 토큰 저장소)
- UX의 핵심 트레이드오프 (예: 수신자별 미리보기 방식)
- 빌드/배포 정책 (예: 코드사이닝 여부)

작지만 누군가 "왜 이렇게 했어요?"라고 물을 만한 결정이면 남긴다.

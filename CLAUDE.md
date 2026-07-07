# SmileShark Mailer — Project CLAUDE.md

## 프로젝트 컨텍스트

스마일샤크(AWS MSP 파트너사) Account Manager의 고객 메일 자동화 도구.

기존 Monday.com + 수작업 Gmail 워크플로우를 대체한다. 핵심 가치는 **고객 DB + 템플릿 기반으로 Gmail 작성창을 자동으로 채워주는 것** (고객사명·담당자명·이슈만 바꿔 1:1 반복 발송).

> ⚠️ **피벗 (2026-06-30) — [ADR-0011](docs/decisions/0011-send-model-pivot-to-handoff.md), [ADR-0012](docs/decisions/0012-client-topology-web-and-extension.md)**
> 조직 관리자가 서드파티 OAuth를 차단해 Gmail API 직접 발송이 불가 → **"작성 보조(핸드오프)" 모델로 전환**. 아래 문서의 일부 항목(Gmail OAuth/Keychain 토큰 저장, Electron 분리, Gmail API mock 테스트)은 **더 이상 유효하지 않다**. 현재 구조:
> - **발송 안 함**: 앱은 Gmail 작성창에 내용을 채워줄 뿐, 발송은 사용자가 Gmail에서. OAuth·토큰·Keychain·Gmail API 전부 폐기.
> - **아키텍처**: 1 백엔드(Fastify+SQLite) + 2 클라이언트 = 웹앱(관리) + 크롬 확장 MV3(Gmail 내 실행).
> - **테스트**: 외부 발송이 없으므로 Gmail API mock 불필요. 순수 함수(templating)·API·렌더링 위주.
> - 구현된 OAuth/토큰저장 코드는 포트폴리오 자산으로 git 이력에 보존.

## 포트폴리오 목적

이 프로젝트는 **포트폴리오 산출물**이다. 단순히 "동작하는 앱"을 넘어 **의사결정 과정과 근거**가 자산이다. 다음 원칙을 따른다:

1. **모든 비자명한 기술 결정은 ADR로 남긴다** — `docs/decisions/NNNN-title.md` 형식.
2. **트레이드오프를 명시한다** — 채택한 안만 적지 말고, **기각한 대안과 그 이유**를 반드시 포함한다.
3. **사후 수정 가능하게 한다** — 결정이 바뀌면 새 ADR로 `Supersedes #N`을 표시하고, 원본은 `Status: Superseded by #M`으로 갱신한다.
4. **README는 면접관/리뷰어 시점**으로 작성한다 — 데모 GIF, 아키텍처 다이어그램, 핵심 기술 의사결정 요약 링크.

## 디렉토리 구조

```
smileshark-mailer/
├── CLAUDE.md                       # 이 파일
├── README.md                       # 포트폴리오 진입점 (추후)
├── docs/
│   ├── llm/                        # LLM용 설계문서 (구현 참조용)
│   │   └── smileshark-mailer.md    # 메인 설계문서
│   └── decisions/                  # ADR (Architecture Decision Records)
│       ├── 0000-template.md
│       ├── 0001-electron-vs-tauri-vs-swiftui.md
│       ├── 0002-sqlite-as-customer-db.md
│       └── ...
├── src/                            # 구현 코드 (Design 게이트 통과 후)
└── tests/
```

## ADR 작성 규칙

- 파일명: `NNNN-kebab-case-title.md` (NNNN은 4자리 정수, 0001부터)
- 템플릿: `docs/decisions/0000-template.md` 사용
- 필수 섹션: Status, Context, Decision, Consequences, Alternatives Considered
- 한 ADR = 한 결정. 여러 결정을 한 파일에 묶지 마라.
- **언제 새 ADR을 만드는가:**
  - 라이브러리/프레임워크 선택 (예: TipTap vs Lexical)
  - 데이터 스키마 핵심 결정 (예: Customer-Contact 1:N 분리)
  - 보안 관련 결정 (예: OAuth 토큰 저장 위치)
  - UX 흐름의 핵심 트레이드오프 (예: 수신자별 미리보기 페이지네이션)
  - 빌드/배포 방식 (예: 코드사이닝 정책)

## 설계문서 위치

- LLM용 메인 설계: `docs/llm/smileshark-mailer.md`
- 같은 토픽의 설계문서가 이미 있으면 새 파일을 만들지 말고 업데이트하라.

## 구현 진행 게이트

글로벌 CLAUDE.md의 Design-First 게이트를 따르되, 본 프로젝트는 **단독 개발 + 포트폴리오** 성격이므로 다음을 추가한다:

- 구현 코드 작성 전, `docs/decisions/` 하위의 **모든 P0 ADR이 Accepted 상태**여야 한다.
- P0 ADR 목록은 설계문서 상단에 정의한다 (예: 기술 스택, DB 스키마, OAuth 방식, 첨부 저장 방식).

## 보안 주의사항

- Gmail OAuth 클라이언트 시크릿, 액세스/리프레시 토큰은 **절대 git에 커밋하지 마라**.
- 토큰은 macOS Keychain에 저장. 코드에서 평문 파일 저장 금지.
- `.gitignore`에 `.env`, `*.token`, `credentials.json` 명시.
- 고객 DB(SQLite 파일)는 개인 정보를 포함하므로 git에 올리지 않는다. 샘플/시드 데이터만 커밋.

## 테스트 정책 (글로벌 CLAUDE.md 보강)

- Electron 메인 프로세스 / 렌더러 분리 테스트.
- Gmail API 호출은 **반드시 mock** (실제 메일 발송 방지).
- 통합 테스트는 Gmail API mock + 실제 SQLite 사용.

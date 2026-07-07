# ADR-0010: 템플릿 본문 저장 포맷 — HTML 단독 (TipTap JSON 미저장)

- **Status**: Accepted
- **Date**: 2026-05-23
- **Deciders**: 개발자 (단독)
- **Tags**: db, editor, architecture
- **Refines**: [ADR-0004](0004-tiptap-editor.md)

## Context

TipTap은 두 가지 직렬화 포맷을 제공한다:

1. **HTML** (`editor.getHTML()`) — 브라우저 표준 마크업. Gmail API의 `message.body.data`에 직접 사용 가능.
2. **ProseMirror JSON** (`editor.getJSON()`) — TipTap 내부 문서 모델. 에디터 상태를 무손실 재현하는 데 최적.

두 포맷 중 DB에 무엇을 저장할지 결정해야 한다.

추가 제약:
- `template` 테이블의 `body_html_template` 컬럼은 이미 `0001_initial_schema.sql`에서 `TEXT NOT NULL`로 정의되어 있다.
- Gmail API는 **HTML을 직접 소비**한다 — JSON을 다시 HTML로 변환하는 레이어가 없어야 발송 경로가 단순해진다.
- Slice 3 범위에서는 `{{변수}}` 치환 없음. 변수 처리는 Slice 4+에서 HTML 문자열 상에서 직접 수행.

## Decision

**채택**: `body_html_template`에 TipTap이 출력한 HTML만 저장. ProseMirror JSON은 저장하지 않는다.

**근거**:
- Gmail API 발송 경로에서 HTML을 그대로 쓸 수 있어 변환 계층 불필요.
- TipTap의 `setContent(html)` API가 안정적으로 HTML을 재파싱해 에디터에 로드한다 — JSON 없이도 편집 재개 가능.
- `template` 테이블 스키마 변경 없이 기존 컬럼을 그대로 사용. 마이그레이션 추가 불필요.
- Slice 3 범위(변수 없음)에서 두 포맷을 동기화하는 비용이 0이어야 한다 — HTML 단독이 그 조건을 만족한다.

**에디터 로드 흐름**:
```
DB read → body_html_template (HTML string)
  → editor.setContent(html, { parseOptions: { preserveWhitespace: 'full' } })
  → TipTap 내부 ProseMirror 문서로 파싱
  → 사용자 편집
  → 저장 시: editor.getHTML() → body_html_template
```

## Consequences

### Positive
- Gmail API 발송 시 DB 값을 바로 사용 (JSON → HTML 변환 불필요).
- 스키마 단순. `body_html_template` 컬럼 하나로 완결.
- TipTap의 HTML 출력은 시맨틱하고 사이드카 JSON 없이도 충분히 구조적.

### Negative / Trade-offs
- HTML→ProseMirror 재파싱 과정에서 TipTap이 생성한 것과 완전히 동일한 JSON이 나오지 않을 수 있다. 실용적으로는 동일하지만, 엄밀한 무손실 왕복이 필요하다면 JSON 저장이 필요하다.
- 향후 TipTap의 HTML 직렬화 방식이 바뀌면 구형 DB 데이터의 로드 품질이 달라질 수 있다. 단, TipTap은 HTML 입력에 하위호환성을 유지하는 편이다.
- 커스텀 노드(예: 미래의 VariableMark) HTML 표현이 설계되어 있지 않으면 재파싱 시 노드 손실 가능. Slice 4+에서 VariableMark를 추가할 때 HTML 직렬화 스펙을 명확히 정의해야 한다.

### Neutral / Follow-ups
- Slice 4+에서 `{{변수}}` VariableMark를 추가할 때, `renderHTML` → `parseHTML` 쌍이 DB HTML을 무손실 왕복하는지 TipTap 커스텀 노드 테스트로 검증해야 한다.
- `body_html_template`에 저장되는 HTML에 대한 DOMPurify 정화: 에디터 출력이라 신뢰도 높으나, Slice 4에서 발송 직전 서버 측 정화를 고려한다.

## Alternatives Considered

### Alt 1: ProseMirror JSON + HTML 둘 다 저장
- **장점**: 에디터 상태 무손실 보존. HTML 파싱 재파싱 불확실성 제거.
- **단점**:
  - 저장 공간 2배 (실제 비율은 JSON이 보통 HTML의 1.5~3배).
  - 두 값의 동기화 책임 발생: 저장 시 반드시 둘 다 갱신해야 하며, 하나만 업데이트되는 버그 경로 생성.
  - Gmail 발송은 HTML만 필요하므로 JSON은 에디터 로드에만 쓰임 — 매 요청마다 JSON을 보내는 비용.
- **기각 이유**: 동기화 부담 > 이점. TipTap의 `setContent(html)` 재파싱이 실용적으로 충분히 안정적.

### Alt 2: ProseMirror JSON만 저장 (HTML은 발송 직전 생성)
- **장점**: 단일 소스. JSON → HTML 변환이 항상 최신 TipTap 버전 기준.
- **단점**:
  - 발송 경로에서 JSON → HTML 변환 단계 추가 (서버 측에 TipTap headless renderer 필요).
  - Node.js 서버에서 TipTap(ProseMirror) 렌더링 — `@tiptap/core`를 서버에도 설치해야 함.
  - 기존 `body_html_template` 컬럼 이름과 불일치 (컬럼 이름 변경 또는 오해 유발).
- **기각 이유**: 서버 측 TipTap 의존성 추가 비용이 크고, 발송 경로가 복잡해짐.

### Alt 3: Markdown 저장 + 발송 직전 HTML 변환
- **장점**: 사람이 읽기 좋은 저장 형식. 버전 관리 diff 가독성 우수.
- **단점**:
  - TipTap은 Markdown 출력을 공식 지원하지 않음 (커뮤니티 플러그인 `tiptap-markdown` 존재하나 완성도 낮음).
  - 표, 하이라이트, 커스텀 노드는 Markdown으로 표현 불가 또는 비표준 확장 필요.
  - Markdown → HTML 변환 시 CSS/스타일 누락.
- **기각 이유**: TipTap의 핵심 기능(표, 하이라이트)이 Markdown으로 표현 불가.

## References

- [TipTap Export — HTML](https://tiptap.dev/docs/editor/api/editor#gethtml)
- [TipTap setContent](https://tiptap.dev/docs/editor/api/commands/content/set-content)
- [ADR-0004: TipTap 에디터 선택](0004-tiptap-editor.md)

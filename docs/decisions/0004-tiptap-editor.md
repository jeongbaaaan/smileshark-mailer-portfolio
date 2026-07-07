# ADR-0004: HTML 리치텍스트 에디터로 TipTap 채택

- **Status**: Accepted
- **Date**: 2026-05-23
- **Deciders**: 개발자 (단독)
- **Tags**: ui, editor

## Context

스마일샤크 미팅 후속 메일은 단순 텍스트가 아니다. 분석된 실제 메일에 등장하는 서식:

- **볼드**: 섹션 헤더(`[스마일샤크의 기술적 혜택]`)
- **취소선**: 변경 사항 강조 (`~~10% 과금~~ → 무상 제공`)
- **노란 배경 하이라이트**: 핵심 혜택 강조 (`무상 제공`, `75%이상 할인`)
- **하이퍼링크**: 시그니처(`회사소개서`, `고객사례집`, `테크서포트`), 본문 내(`AWS 통합 빌링 계약 설문`)
- **표**: 계약 프로세스 4단계 안내
- **번호 매기기**: `1) 2) 3)` 형식 리스트

요구사항:
- HTML 출력이 **Gmail에서 깨지지 않게 깔끔**해야 함 (인라인 스타일 위주, contenteditable 부산물 없음)
- 템플릿 변수(`{{고객사명}}` 등)를 노드로 처리해서 치환 시 서식 보존
- React/TypeScript 친화
- 표/하이라이트/취소선 기본 지원 또는 검증된 확장 존재

## Decision

**채택**: TipTap (with extensions: StarterKit, Table, Highlight, Link, Strike, Placeholder)

**근거**:
- ProseMirror 기반 → 정형화된 문서 모델. contenteditable의 비정형 HTML 출력 문제 해결.
- 공식 확장으로 표(@tiptap/extension-table), 하이라이트(@tiptap/extension-highlight), 취소선이 1급 지원.
- React 통합(`@tiptap/react`) 성숙. `useEditor` 훅으로 상태 관리 명확.
- 커스텀 노드(Mark/Node)를 만들기 쉬워 **템플릿 변수 토큰**을 1급 시민으로 처리 가능 (단순 문자열 치환 대비 안정적).
- HTML 출력이 시맨틱하고 Gmail 호환성 양호 (Gmail은 일부 CSS 미지원, TipTap 출력은 그 범위 내).

## Consequences

### Positive
- 표 삽입/삭제/병합, 셀 정렬 등 기본 UI 즉시 사용.
- 노란 하이라이트는 `<mark>` 요소로 출력 → Gmail에서 정상 렌더링.
- 템플릿 변수를 `VariableMark`로 정의하면 사용자가 실수로 변수를 일부만 지우는 사고 방지.
- 확장 시스템이 모듈식이라 필요할 때 기능 추가 (e.g., 이미지 inline, 코드 블록).

### Negative / Trade-offs
- 번들 크기 증가 (~150KB minified, 확장 포함). Electron 컨텍스트에서 무시 가능.
- ProseMirror 학습 곡선 (커스텀 노드 만들 때).
- 일부 Gmail 클라이언트(특히 모바일)에서 `<mark>`가 노란색 대신 흰색일 수 있음 → inline `background-color` 폴백 필요.

### Neutral / Follow-ups
- Gmail 렌더링 호환성 테스트: 데스크톱 Gmail 웹 / iOS Gmail / Outlook 클라이언트에서 샘플 메일 확인.
- 첨부 이미지(inline image) 지원은 v2에서 검토 (별도 ADR).

## Alternatives Considered

### Alt 1: Lexical (Meta)
- **장점**:
  - 신세대 에디터, 성능 최적화 우수.
  - React 1급 통합.
- **단점**:
  - 표 확장이 **공식 미지원** (커뮤니티 플러그인 존재하나 미성숙).
  - 하이라이트 확장 별도 구현 필요.
  - 문서/예제 양이 TipTap 대비 적음.
- **기각 이유**: 표가 본 앱의 필수 기능인데 공식 미지원. 직접 구현 부담이 너무 큼.

### Alt 2: Quill
- **장점**: 오래된 검증된 에디터, 가벼움.
- **단점**:
  - 표 지원이 **써드파티 quill-better-table에 의존**, 메인테이닝 활발하지 않음.
  - HTML 출력이 Delta JSON 기반이라 변환 단계 추가 필요.
  - React 통합(react-quill)이 미세하게 뒤처짐.
- **기각 이유**: 표 안정성 + Delta 변환 부담.

### Alt 3: Slate
- **장점**: 매우 유연, 완전 커스터마이즈.
- **단점**:
  - 너무 저수준 → 표/하이라이트/링크 모두 직접 구현.
  - 학습/개발 시간 대폭 증가.
- **기각 이유**: 단독 개발자에게 비용 과다. "유연성"은 본 앱에 필요 이상.

### Alt 4: Plain contenteditable + 직접 구현
- **장점**: 의존성 0.
- **단점**: contenteditable의 브라우저별 동작 차이 + 비정형 HTML 출력 문제 해결에 수개월.
- **기각 이유**: 거의 모든 리치텍스트 에디터가 contenteditable을 피하기 위해 만들어진 이유 그대로.

### Alt 5: Draft.js (Meta, deprecated)
- **장점**: 한때 표준.
- **단점**: Meta가 사실상 유지보수 중단 (2022~).
- **기각 이유**: 디프리케이트된 라이브러리.

### Alt 6: 외부 호스팅 에디터 (Froala, TinyMCE 상용)
- **장점**: 표/리치텍스트 완성도 매우 높음.
- **단점**: 상용 라이선스 비용. 오픈소스 대안으로 충분.
- **기각 이유**: 비용 + 본 앱 규모에 비해 과잉.

## References

- [TipTap Documentation](https://tiptap.dev/)
- [TipTap Table Extension](https://tiptap.dev/api/nodes/table)
- [TipTap Highlight Extension](https://tiptap.dev/api/marks/highlight)
- [Gmail HTML CSS Support](https://developers.google.com/gmail/design/css)

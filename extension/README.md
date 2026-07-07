# SmileShark Mailer — 크롬 확장 (Gmail 동반자)

Gmail 페이지에 패널을 주입해, 고객 DB·템플릿을 골라 작성창에 채워주는 확장(ADR-0012).
데이터는 로컬 백엔드(`localhost:3000`)를 공유한다 — 확장 자체는 저장소를 갖지 않는다.

## 구조

| 파일 | 역할 |
|---|---|
| `manifest.json` | MV3 매니페스트 (content script + background SW + localhost 권한) |
| `src/content.ts` | Gmail에 런처 버튼·패널 주입, 템플릿·고객 렌더 |
| `src/background.ts` | localhost API 대리 fetch (CORS 회피) |
| `dist/` | esbuild 번들 산출물 (gitignored) |

## 개발/로드 방법

1. **번들 빌드**
   ```
   npm run build:ext        # 1회 빌드
   npm run watch:ext        # 파일 변경 시 자동 재빌드
   ```
2. **백엔드 실행** (데이터 소스)
   ```
   npm run dev              # localhost:3000 (+ 관리 웹앱 5173)
   ```
3. **Chrome에 언팩 로드**
   - `chrome://extensions` → 우상단 **개발자 모드** ON
   - **압축해제된 확장 프로그램을 로드** → 이 `extension/` 폴더 선택
   - 코드 변경 후에는 확장 카드의 **새로고침(↻)** 클릭 (background 변경 시 특히)
4. **Gmail에서 확인**
   - `https://mail.google.com` 열기
   - 우하단 **🦈 SmileShark** 버튼 클릭 → 패널에 템플릿(단계별)·고객사 목록 표시

## 현재 범위 (R3)

- ✅ 패널 주입 + 백엔드 연결 + 템플릿(단계별)·고객 표시
- ✅ 템플릿·고객사·담당자 선택 → 변수 입력 → 미리보기
- ✅ **작성창 채우기**: 제목·본문 주입. **Gmail 서명(명함) 보존** — 본문을 통째로 덮지 않고 서명 위에 삽입, 재클릭해도 중복 없음.
- ✅ 패널을 **헤더 드래그로 이동** 가능 (기본 위치 좌하단 — 작성창과 안 겹침).
- ✅ **받는사람 자동 입력(best-effort)**: 담당자 선택 시 그 이메일, 콜드메일은 직접 입력한 이메일을 Gmail 받는사람 필드에 채우기 시도. Gmail이 자동완성 칩 컴포넌트라 100% 보장은 아니므로, 실패 시를 대비해 패널 미리보기에 이메일을 항상 표시(수동 입력 대비). 상태 메시지로 성공/실패 여부 안내.
- ⛔ CC 프리셋 · `chrome.storage` 캐시 · 수동 "보냄 표시" 로그는 **R4**

## 사용 흐름 (R3)

1. Gmail에서 **새 메일 작성**(작성창 열기)
2. 🦈 패널 → 템플릿 선택 → 고객사 → 담당자 선택
3. 변수 입력 (고객사명·담당자명은 자동, 제안월 등은 직접) → 미리보기 확인
4. **작성창 채우기** → 열린 작성창에 제목·본문(·받는사람) 주입 → Gmail에서 검토 후 발송

## 참고

- 백엔드가 꺼져 있으면 패널이 "연결할 수 없음"을 표시한다 (정상 — `npm run dev` 필요).
- CORS: 백엔드가 `chrome-extension://` origin을 허용한다([src/web/index.ts](../src/web/index.ts)).

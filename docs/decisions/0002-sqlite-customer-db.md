# ADR-0002: 고객 DB로 SQLite (better-sqlite3) 채택

- **Status**: Accepted
- **Date**: 2026-05-23
- **Deciders**: 개발자 (단독)
- **Tags**: data, persistence

## Context

기존 Monday.com 기반 고객 관리 워크플로우가 불편해서 앱 내부 DB로 대체한다. 저장 대상:

- **Customer** (회사): 회사명, 도메인, AWS account, 메모
- **Contact** (담당자): 회사 N:1 관계, 이름/이메일/직책
- **Template**: 메일 템플릿 본문(HTML) + 변수 정의 + 기본 첨부/CC
- **Attachment**: 재사용 첨부파일 메타데이터 (파일 경로, 표시명)
- **SendHistory**: 발송 이력 메타 + Gmail message ID
- **CcPreset**: CC 프리셋 (영업미팅용, 기술미팅용 등)

요구사항:
- 관계형 쿼리 필요 (회사 → 담당자 → 발송 이력)
- 외부 서비스 의존성 최소화 (오프라인 동작)
- 백업/이주 쉬워야 함 (포트폴리오 데모 환경 옮길 때)
- 단일 사용자, 동시성 고려 불필요

## Decision

**채택**: SQLite (Node.js에서 `better-sqlite3` 라이브러리 사용)

**근거**:
- 단일 파일 DB → 백업/이주가 파일 복사 한 번.
- `better-sqlite3`는 **동기식 API**라 코드가 단순. async/await 트랜잭션 지옥 없음. 단일 사용자라 블로킹 없음.
- ACID 보장 + 관계형 쿼리 + 인덱스 → Monday.com 대비 자유롭게 확장 가능.
- 마이그레이션은 `umzug` 또는 자체 SQL 파일 시퀀스로 처리.
- 향후 클라우드 동기화가 필요해지면 SQLite → Turso/LiteFS로 자연 확장 경로 존재.

## Consequences

### Positive
- 외부 서비스 종속 0 (오프라인에서도 동작).
- 단일 `.sqlite` 파일이라 git에서 시드 데이터만 커밋 가능.
- 트랜잭션 + foreign key + CHECK 제약으로 데이터 무결성 보장.

### Negative / Trade-offs
- 다중 사용자/동시 쓰기 시나리오는 미지원 (현 요건엔 무관).
- 풀텍스트 검색은 FTS5 확장을 별도 활성화해야 함 (필요 시).

### Neutral / Follow-ups
- 스키마 변경 시 마이그레이션 파일을 `src/db/migrations/`에 순번 관리.
- 백업 정책: 앱 시작 시 `userData/db.sqlite`를 `userData/backups/db-YYYYMMDD.sqlite`로 일별 복제 (별도 ADR 가능).

## Alternatives Considered

### Alt 1: JSON 파일 저장
- **장점**: 의존성 0, 사람이 읽기 쉬움.
- **단점**:
  - 관계형 쿼리 없음 → 코드에서 manual join.
  - 동시 쓰기 시 손상 위험 (atomic write 직접 구현 필요).
  - 데이터 1000건 넘으면 매번 전체 파싱 → 성능 급락.
- **기각 이유**: Customer-Contact-SendHistory 3-way 관계 쿼리가 필수. JSON으로는 코드 복잡도 폭발.

### Alt 2: IndexedDB (렌더러 내장)
- **장점**: 브라우저/Electron 렌더러에서 즉시 사용 가능, 설정 0.
- **단점**:
  - 메인 프로세스에서 접근 불가 → 백업/마이그레이션 도구 작성 어려움.
  - 스키마 변경 시 onupgradeneeded 콜백 흐름이 복잡.
  - SQL 쿼리 불가 → 모든 인덱스/필터 코드로 구현.
- **기각 이유**: Electron의 메인/렌더러 분리 모델에서 데이터 계층은 메인 프로세스가 소유해야 한다(렌더러는 신뢰 경계 외부 취급). IndexedDB는 렌더러에 묶여 이 원칙 위반.

### Alt 3: PostgreSQL / MySQL
- **장점**: 산업 표준, 강력한 기능.
- **단점**:
  - 별도 서버 프로세스 필요 (사용자 머신에 PG/MySQL 설치 강제).
  - 단일 사용자/오프라인 도구에 과잉 인프라.
- **기각 이유**: 비용 대비 가치 없음. 본 앱은 클라이언트 사이드 단독 DB로 충분.

### Alt 4: Supabase / Firestore (클라우드 DB)
- **장점**: 다기기 동기화, 백엔드 자동.
- **단점**:
  - **고객 개인정보(이메일, 회사 정보)를 외부 클라우드에 저장하는 보안/규정 이슈**.
  - 네트워크 의존 → 오프라인 사용 불가.
  - 무료 티어 제한.
- **기각 이유**: B2B 고객 정보를 제3자 클라우드에 보내는 것은 MSP 업무 관행상 부담. 로컬 우선 원칙 유지.

### Alt 5: DuckDB
- **장점**: 분석 쿼리 빠름, 컬럼 저장.
- **단점**: OLTP(빈번한 단건 insert/update)에 최적화 안됨. 현 워크로드는 OLTP.
- **기각 이유**: 워크로드 미스매치.

## References

- [better-sqlite3 documentation](https://github.com/WiseLibs/better-sqlite3)
- [SQLite When To Use](https://www.sqlite.org/whentouse.html)
- [Electron Storage Best Practices](https://www.electronjs.org/docs/latest/tutorial/process-model)

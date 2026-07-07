# ADR-0015: DB를 로컬 SQLite → Supabase(Postgres) 호스팅으로 이전

- **Status**: Accepted
- **Date**: 2026-07-01
- **Deciders**: 개발자 (단독)
- **Tags**: architecture, db, infra
- **Amends**: [ADR-0002](0002-sqlite-customer-db.md) (SQLite 채택 — 데이터 저장소를 Postgres로 교체), [ADR-0006](0006-web-first-dev-strategy.md)

## Context

기기 간 작업 연속성이 필요해졌다: 회사 노트북과 개인(집) 노트북에서 **같은 데이터**(고객사·담당자·파이프라인·발송이력)로 이어서 작업해야 한다.

현재 데이터는 로컬 `.data/smileshark.sqlite`에 있고 `.gitignore`로 제외되므로 **git으로 동기화되지 않는다**. 코드·시드 템플릿만 GitHub로 이동하고, 실제 운영 데이터는 로컬에 묶인다.

제약/요구:
- 데이터가 한 곳(클라우드)에 있어 양쪽 기기가 같은 상태를 봐야 함.
- 무료로 시작. Supabase 무료 플랜: DB 500MB·egress 5GB/월, 7일 비활성 시 일시정지(복구 가능). 이 앱 데이터량(수 KB~MB)엔 여유가 큼.
- 확장(Gmail)·웹앱 프론트는 되도록 그대로 두고 싶음.
- 고객 개인정보가 클라우드로 나감 → 시크릿·접근 관리 필요.

## Decision

**채택**: 데이터 저장소를 **Supabase의 Postgres**로 이전한다. **API 서버(Fastify)는 로컬 유지**하고 DB만 클라우드로 옮긴다(양쪽 노트북에서 `npm run dev` → 같은 Supabase DB).

세부:
1. **드라이버**: `pg`(node-postgres) Pool 기반 **비동기** 데이터 계층. 기존 `better-sqlite3`(동기) 제거.
2. **서비스 async화**: Customer/Contact/TemplateCrud/History/Health/Auth 서비스의 모든 DB 접근을 `async/await`로 전환. 라우트는 이미 async 핸들러라 `await service.x()`만 추가.
3. **스키마**: 기존 SQLite 마이그레이션 8개를 하나씩 포팅하지 않고, **현재 최종 스키마를 Postgres용 통합 초기 스키마 1개**로 재작성한다(Supabase에 보존할 기존 데이터가 없으므로). SQLite 마이그레이션은 git 이력에 그대로 보존.
   - 타입 매핑: `INTEGER PK AUTOINCREMENT` → `GENERATED ALWAYS AS IDENTITY`, `DATETIME DEFAULT CURRENT_TIMESTAMP` → `timestamptz DEFAULT now()`, `TEXT`/`INTEGER` 유지, `CHECK`/FK 유지.
4. **시크릿**: 연결 문자열을 `.env`의 `DATABASE_URL`로. `.env`는 이미 gitignored. 코드엔 절대 하드코딩 금지.
5. **테스트**: 오프라인·고속 유지를 위해 **`pg-mem`(인메모리 Postgres)** 로 단위/통합 테스트 실행. 최종 검증은 실제 Supabase 대상으로 수동. (pg-mem은 완전 호환이 아니므로 불일치 시 실 DB 기준.)
6. **작업 격리**: `feat/supabase-postgres` 브랜치에서 진행. main(로컬 SQLite 동작본)은 안전하게 유지, 완료·검증 후 병합.

**근거**:
- "API 로컬 + DB 클라우드"가 최소 변경으로 데이터 공유를 달성. 확장·프론트 불변.
- 통합 초기 스키마가 8개 포팅보다 깔끔(신규 DB라 이력 보존 불필요).
- Postgres/Supabase는 포트폴리오 인지도·확장성(추후 팀 공유·호스팅) 유리.

## Consequences

### Positive
- 회사/집 노트북이 동일 데이터 — 파이프라인·이력·고객이 어디서든 최신.
- 발송이력이 영구 보존(로컬 DB 유실 위험 제거).
- Postgres 생태계(대시보드·백업·향후 인증/실시간) 접근.

### Negative / Trade-offs
- **데이터 계층 전면 async 리팩터** — 서비스·테스트 다수 수정. 이번 작업 중 가장 큼.
- **네트워크 의존** — 오프라인이면 앱이 DB에 못 붙음(로컬 SQLite는 오프라인 동작했음).
- **7일 비활성 시 프로젝트 일시정지** — 재사용 시 대시보드에서 복구 필요.
- **개인정보가 클라우드로** — 시크릿 관리·접근 통제 필요. 무료 플랜은 단일 사용자 전제.
- `better-sqlite3` 관련 코드/의존성 제거.

### Neutral / Follow-ups
- 팀 공유가 필요해지면 API 자체 호스팅 + 인증(RLS/JWT) — 별도 ADR.
- 오프라인 캐시가 중요해지면 확장의 `chrome.storage` 캐시와 결합 검토.
- 로컬 개발용으로 `supabase start`(Docker) 옵션도 있으나, Docker 미가정으로 pg-mem 채택.

## Alternatives Considered

### Alt 1: Turso (클라우드 SQLite)
- **장점**: SQL 문법 유지(마이그레이션 포팅 최소), 테스트도 libsql `:memory:`로 유지 가능.
- **단점**: 여전히 sync→async 리팩터 필요(libsql은 async). Postgres 대비 생태계·인지도 낮음.
- **기각 이유**: 사용자가 Supabase 선호(무료·포트폴리오·확장성). 리팩터 규모 차이는 async 부분이 지배적이라 크지 않음.

### Alt 2: 파일 동기화(iCloud/Dropbox로 .data 공유)
- **장점**: 코드 변경 0.
- **단점**: 두 기기 동시 사용 시 sqlite 파일 충돌·손상 위험. 견고하지 않음.
- **기각 이유**: 임시방편. 지속 가능한 해법 아님.

### Alt 3: 로컬 SQLite 유지(ADR-0002 그대로)
- **장점**: 오프라인·단순·현 코드 유지.
- **단점**: 기기 간 데이터 공유 불가 — 핵심 요구 미충족.
- **기각 이유**: 요구사항(연속 작업)을 못 풂.

## References

- [ADR-0002](0002-sqlite-customer-db.md) — 본 ADR이 교체하는 SQLite 결정
- [Supabase pricing](https://supabase.com/pricing) — 무료 플랜 한도(2026-07 확인: 500MB/5GB egress/7일 비활성 정지)
- [node-postgres](https://node-postgres.com/) · [pg-mem](https://github.com/oguimbal/pg-mem)

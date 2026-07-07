# ADR-0008: OAuth 토큰 저장 — dev는 AES-GCM 파일, prod(Electron)는 macOS Keychain

- **Status**: Superseded by [ADR-0011](0011-send-model-pivot-to-handoff.md)
- **Date**: 2026-05-23
- **Deciders**: 개발자 (단독)
- **Tags**: security, auth, build
- **Refines**: [ADR-0003](0003-gmail-api-oauth-keychain.md), [ADR-0006](0006-web-first-dev-strategy.md)

> **갱신 (2026-06-30)**: 발송 모델 피벗으로 OAuth 토큰 자체가 사라져 저장 전략이 무효 — [ADR-0011](0011-send-model-pivot-to-handoff.md) 참조. (구현된 AES-GCM FileTokenStore 코드는 포트폴리오 자산으로 git 이력에 보존)

## Context

ADR-0003은 OAuth 토큰을 **macOS Keychain**(`keytar`)에 저장하기로 결정했다. 그러나 ADR-0006에서 **web-first dev 전략**을 채택하면서, Slice 2~7 동안에는 Electron이 없는 **순수 Node 서버 + 브라우저** 환경에서 동작해야 한다.

`keytar`는 native binding을 가진 Node 패키지로 일반 Node 환경에서도 동작은 한다. 다만 다음 이슈가 있다:

- `keytar`는 Apple Silicon에서 prebuilt 바이너리 빌드 이슈가 종종 발생. CI에서 `node-gyp` 의존성.
- macOS Keychain은 "어떤 앱이 접근하는지" 코드사이닝/Bundle ID로 식별한다. Electron 패키징 전에는 `node` 자체로 등록돼 의미 있는 접근 제어가 안 됨.
- dev 단계에서 keytar에 의존하면 컨테이너/CI에서 통합 테스트 돌리기 어려워짐.

요구사항:
- dev 단계에서도 토큰을 **암호화** 저장 (평문 절대 금지 — CLAUDE.md 보안 룰).
- prod(Electron) 단계에서는 OS 표준 시크릿 저장소 활용 (ADR-0003 결정 유지).
- 두 단계 간 마이그레이션이 가능해야 함 (사용자가 dev 토큰으로 시작했다가 패키지 앱으로 옮길 때).
- 토큰 저장 인터페이스는 **단일 추상화** (서비스 코드는 어느 구현인지 모름).

## Decision

**채택**: 환경별 두 구현체를 가진 `TokenStore` 인터페이스 도입.

```ts
interface TokenStore {
  load(): Promise<StoredToken | null>;
  save(token: StoredToken): Promise<void>;
  clear(): Promise<void>;
}
```

- **dev (web-first 단계)**: `FileTokenStore`
  - 파일: `.data/google-token.json`
  - 알고리즘: **AES-256-GCM**
  - 키 생성: 첫 실행 시 `crypto.randomBytes(32)`로 생성해 `.data/.token-key`에 저장 (mode `0600`, gitignored).
  - 키 파일 자체는 평문 — 이건 dev 단계의 의도적 트레이드오프 (아래 "왜 키도 평문인지" 참고).
- **prod (Electron 단계, Slice 8+)**: `KeychainTokenStore`
  - `keytar.setPassword('smileshark-mailer', email, JSON.stringify(token))`
  - macOS Keychain은 OS 차원에서 접근 제어 + 코드사이닝 검증.
- 환경 분기: `buildServer({ tokenStore })`로 주입. 기본값은 환경변수 `NODE_ENV` 기반 팩토리.

**왜 dev에서 키도 평문(`.token-key`)인가?**
- dev 단계의 위협 모델: "git에 토큰이 올라가는 사고" + "다른 프로세스가 우연히 토큰 파일을 읽어 발송 권한 탈취".
- 양쪽 다 **파일 분리 + .gitignore + 0600 권한**으로 충분히 차단된다.
- 마스터 패스워드 방식은 단일 사용자 dev 환경에 UX 마찰만 줌. prod에서는 어차피 Keychain으로 옮긴다.

**마이그레이션**:
- dev → Electron 전환 시점에 일회성 "Connect 다시 해주세요" 동의 화면을 띄운다. 토큰 자동 이전 안 함 (단순함 + 보안 명확성).

## Consequences

### Positive
- web-first 단계에서 native 빌드 의존성 0개. CI도 그냥 `npm test` 한 줄로 끝.
- 단일 인터페이스라 서비스 코드는 어느 환경인지 모름 → 테스트 mock도 쉬움.
- 평문 저장 금지 룰을 dev에서도 만족.
- prod 전환 시 변경 범위가 `TokenStore` 구현체 하나 + DI 한 줄로 한정.

### Negative / Trade-offs
- dev에서 키 파일이 평문이라 "토큰 파일 + 키 파일을 같이 유출"하면 보호 안 됨. 이건 dev 단계의 의도적 한계로 명시.
- 사용자가 dev → prod 전환 시 재로그인 한 번 필요. 자동 마이그레이션 안 함.
- 두 구현체 유지 비용 발생 (테스트 2배). 인터페이스가 좁아 비용은 낮음.

### Neutral / Follow-ups
- Windows/Linux 대응 시 `keytar`는 각 OS 시크릿 저장소로 자동 분기 → 별도 ADR 불필요.
- Electron 전환 ADR(작성 예정)에서 `keytar` 버전 + native rebuild 전략 명시.
- 키 파일 회전 정책: 사용자가 명시적으로 "재발급" 누르면 키+토큰 모두 회전. 자동 회전은 안 함 (단순함 우선).

## Alternatives Considered

### Alt 1: dev에서도 keytar 그대로 사용
- **장점**: 단일 구현체 → 코드 단순.
- **단점**:
  - Apple Silicon node-gyp 빌드 실패 사례 보고됨 (prebuild-install 실패 시 환경 손상).
  - CI 컨테이너에서 keytar는 D-Bus/Secret Service 부재로 동작 안 함 → 별도 mock 필요.
  - Bundle ID 없는 `node` 프로세스가 Keychain에 entry를 만들면 사용자의 일반 Keychain을 오염시킴.
- **기각 이유**: 단일 구현체의 이점보다 빌드/CI 마찰 비용이 큼.

### Alt 2: 사용자 입력 마스터 패스워드로 토큰 암호화
- **장점**: 키 파일이 디스크에 없음.
- **단점**:
  - 매 실행마다 비밀번호 입력 → 단일 사용자 도구로 과한 UX 마찰.
  - 비밀번호 잊으면 토큰 영구 손실 → 재로그인 강제 (오히려 안 한 것만 못함).
- **기각 이유**: 본 앱은 1인 사용자 도구. 마스터 패스워드는 멀티 유저/자동화 안 되는 환경에만 정당화됨.

### Alt 3: 평문 JSON (`.data/google-token.json`만)
- **장점**: 코드 가장 단순.
- **단점**: CLAUDE.md "평문 저장 금지" 룰 위반. 다른 프로세스가 파일 읽으면 즉시 발송 권한 탈취.
- **기각 이유**: 보안 룰 위반. 포트폴리오 가치 손상.

### Alt 4: OS의 환경변수에 토큰 저장 (`launchctl setenv`)
- **장점**: 파일 아님.
- **단점**:
  - 환경변수는 자식 프로세스로 누설되기 쉬움 (`ps -E` 등).
  - 영속화하려면 `.zshrc`에 박는 안티패턴.
- **기각 이유**: 환경변수는 시크릿 저장소가 아님 (12-factor도 "secret"이 아닌 "config"용).

### Alt 5: 외부 시크릿 매니저 (Vault, AWS Secrets Manager 등)
- **장점**: 엔터프라이즈 표준.
- **단점**: 1인 데스크톱 도구에 인프라 과잉.
- **기각 이유**: 범위 밖.

## References

- [ADR-0003: Gmail API + OAuth + Keychain](0003-gmail-api-oauth-keychain.md)
- [ADR-0006: Web-first dev strategy](0006-web-first-dev-strategy.md)
- [Node.js crypto - createCipheriv](https://nodejs.org/api/crypto.html#cryptocreatecipherivalgorithm-key-iv-options)
- [NIST SP 800-38D (GCM mode)](https://csrc.nist.gov/publications/detail/sp/800-38d/final)
- [keytar known issues on Apple Silicon](https://github.com/atom/node-keytar/issues/445)

import type { HealthResponse } from '@shared/api-contract';

/**
 * HealthService — 백엔드 살아있음을 확인하기 위한 최소 서비스.
 *
 * 의도적으로 외부 의존성 0 (DB/외부 API에 닿지 않음).
 * 의존성 health check는 향후 필요 시 별도 readiness 엔드포인트로 분리.
 */
export class HealthService {
  check(): HealthResponse {
    return {
      ok: true,
      ts: new Date().toISOString(),
    };
  }
}

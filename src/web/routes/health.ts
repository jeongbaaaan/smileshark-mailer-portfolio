import type { FastifyInstance } from 'fastify';
import { HealthService } from '@server/services/HealthService';

const healthService = new HealthService();

/**
 * GET /api/health
 * Slice 0 부트스트랩 검증용. 백엔드가 응답하는지만 확인.
 */
export async function healthRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/health', async () => {
    return healthService.check();
  });
}

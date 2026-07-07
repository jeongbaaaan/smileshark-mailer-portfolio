import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { HistoryService } from '@server/services/HistoryService';
import type { CreateHistoryInput } from '@shared/types';
import { requireBody } from './_utils';

export interface HistoryRoutesOpts {
  historyService: HistoryService;
}

/**
 * /api/history — 수동 "보냄 표시" 기록 + 조회 (ADR-0011).
 * 앱은 발송하지 않으므로 이력은 사용자가 확장에서 표시한 메타데이터만 담는다.
 */
export function historyRoutes({
  historyService,
}: HistoryRoutesOpts): FastifyPluginAsync {
  return async function (fastify: FastifyInstance) {
    fastify.get('/history', async () => {
      return historyService.list();
    });

    fastify.post<{ Body: CreateHistoryInput }>(
      '/history',
      async (req, reply) => {
        const body = requireBody(req.body);
        const created = await historyService.create(body);
        return reply.status(201).send(created);
      },
    );
  };
}

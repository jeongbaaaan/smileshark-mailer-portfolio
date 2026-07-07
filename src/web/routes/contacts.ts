import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { ContactService } from '@server/services/ContactService';
import type { UpdateContactInput } from '@shared/types';
import { parseId, requireBody } from './_utils';

export interface ContactRoutesOpts {
  contactService: ContactService;
}

/**
 * /api/contacts — 담당자 단건 수정/삭제.
 *
 * 생성은 /api/customers/:id/contacts (customer 컨텍스트가 필요).
 */
export function contactRoutes({
  contactService,
}: ContactRoutesOpts): FastifyPluginAsync {
  return async function (fastify: FastifyInstance) {
    fastify.put<{ Params: { id: string }; Body: UpdateContactInput }>(
      '/contacts/:id',
      async (req) => {
        const id = parseId(req.params.id);
        const patch = requireBody(req.body);
        return contactService.update(id, patch);
      },
    );

    fastify.delete<{ Params: { id: string } }>(
      '/contacts/:id',
      async (req, reply) => {
        const id = parseId(req.params.id);
        await contactService.delete(id);
        return reply.status(204).send();
      },
    );
  };
}

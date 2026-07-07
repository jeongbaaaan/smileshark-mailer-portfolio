import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { TemplateCrudService } from '@server/services/TemplateCrudService';
import type { CreateTemplateInput, UpdateTemplateInput } from '@shared/types';
import { parseId, requireBody } from './_utils';

export interface TemplateRoutesOpts {
  templateService: TemplateCrudService;
}

export function templateRoutes({
  templateService,
}: TemplateRoutesOpts): FastifyPluginAsync {
  return async function (fastify: FastifyInstance) {
    fastify.get('/templates', async () => {
      return templateService.list();
    });

    fastify.get<{ Params: { id: string } }>(
      '/templates/:id',
      async (req, reply) => {
        const id = parseId(req.params.id);
        const result = await templateService.get(id);
        if (!result) {
          return reply
            .status(404)
            .send({ error: 'NotFound', message: `Template ${id} not found` });
        }
        return result;
      },
    );

    fastify.post<{ Body: CreateTemplateInput }>(
      '/templates',
      async (req, reply) => {
        const body = requireBody(req.body);
        const created = await templateService.create(body);
        return reply.status(201).send(created);
      },
    );

    fastify.put<{ Params: { id: string }; Body: UpdateTemplateInput }>(
      '/templates/:id',
      async (req) => {
        const id = parseId(req.params.id);
        const body = requireBody(req.body);
        return templateService.update(id, body);
      },
    );

    fastify.delete<{ Params: { id: string } }>(
      '/templates/:id',
      async (req, reply) => {
        const id = parseId(req.params.id);
        await templateService.delete(id);
        return reply.status(204).send();
      },
    );
  };
}

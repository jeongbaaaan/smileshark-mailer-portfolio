import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { CustomerService } from '@server/services/CustomerService';
import type { ContactService } from '@server/services/ContactService';
import type {
  CreateCustomerInput,
  UpdateCustomerInput,
  CreateContactInput,
} from '@shared/types';
import { parseId, requireBody } from './_utils';

export interface CustomerRoutesOpts {
  customerService: CustomerService;
  contactService: ContactService;
}

/**
 * /api/customers — 회사 CRUD + 회사 하위 담당자 생성.
 *
 * 라우트는 서비스를 호출하는 얇은 어댑터. 비즈니스 규칙은 서비스 계층에 위임한다.
 * 에러 → HTTP 매핑은 buildServer의 setErrorHandler가 처리한다.
 */
export function customerRoutes({
  customerService,
  contactService,
}: CustomerRoutesOpts): FastifyPluginAsync {
  return async function (fastify: FastifyInstance) {
    fastify.get('/customers', async () => {
      return customerService.list();
    });

    fastify.get<{ Params: { id: string } }>(
      '/customers/:id',
      async (req, reply) => {
        const id = parseId(req.params.id);
        const result = await customerService.getWithContacts(id);
        if (!result) {
          return reply.status(404).send({
            error: 'NotFound',
            message: `Customer ${id} not found`,
          });
        }
        return result;
      },
    );

    fastify.post<{ Body: CreateCustomerInput }>(
      '/customers',
      async (req, reply) => {
        const body = requireBody(req.body);
        const created = await customerService.create(body);
        return reply.status(201).send(created);
      },
    );

    fastify.put<{ Params: { id: string }; Body: UpdateCustomerInput }>(
      '/customers/:id',
      async (req) => {
        const id = parseId(req.params.id);
        const patch = requireBody(req.body);
        return customerService.update(id, patch);
      },
    );

    fastify.delete<{ Params: { id: string } }>(
      '/customers/:id',
      async (req, reply) => {
        const id = parseId(req.params.id);
        await customerService.delete(id);
        return reply.status(204).send();
      },
    );

    // 회사 하위 담당자 생성 — REST상 자연스러운 위치 (POST /api/customers/:id/contacts).
    fastify.post<{
      Params: { id: string };
      Body: Omit<CreateContactInput, 'customer_id'>;
    }>('/customers/:id/contacts', async (req, reply) => {
      const customer_id = parseId(req.params.id);
      const body = requireBody(req.body);
      const created = await contactService.create({ ...body, customer_id });
      return reply.status(201).send(created);
    });
  };
}

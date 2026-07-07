import { ValidationError } from '@server/errors';

/**
 * URL 파라미터 문자열을 양의 정수 id로 파싱한다.
 * 실패 시 ValidationError → 400 BadRequest.
 */
export function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError(`Invalid id: ${raw}`);
  }
  return id;
}

/**
 * 라우트 본문이 비어있지 않은 객체인지 검증.
 * Fastify는 Content-Type이 없는 요청에 대해 body=undefined로 둘 수 있다 — 무음 no-op 방지.
 */
export function requireBody<T extends object>(body: T | undefined | null): T {
  if (!body || Object.keys(body).length === 0) {
    throw new ValidationError('Request body is required and must not be empty');
  }
  return body;
}

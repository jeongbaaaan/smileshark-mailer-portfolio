/**
 * 서비스 계층이 던지는 도메인 에러.
 *
 * 라우팅 어댑터(Fastify error handler, Slice 8 IPC handler)가 이 에러들을
 * HTTP 상태 또는 IPC 응답으로 매핑한다.
 */

export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class NotFoundError extends DomainError {}
export class ValidationError extends DomainError {}
export class ConflictError extends DomainError {}

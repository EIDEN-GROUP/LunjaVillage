import type { SessionUser } from '@lunja/contracts';

declare module 'fastify' {
  interface FastifyRequest {
    sessionUser: SessionUser | null;
  }
}

export {};

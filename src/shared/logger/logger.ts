import type { FastifyServerOptions } from 'fastify';
import { currentRequestContext } from '../context/request-context.js';

export interface LogStream {
  write(message: string): void;
}

export function loggerOptions(
  level = process.env.LOG_LEVEL ?? 'info',
  stream?: LogStream,
): FastifyServerOptions['logger'] {
  return {
    level,
    mixin() {
      const context = currentRequestContext();
      return {
        businessProcessId: context.businessProcessId,
        ...(context.userId ? { userId: context.userId } : {}),
      };
    },
    ...(stream ? { stream } : {}),
  };
}

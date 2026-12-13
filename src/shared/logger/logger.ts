import type { FastifyServerOptions } from 'fastify';

export function loggerOptions(
  level = process.env.LOG_LEVEL ?? 'info',
): FastifyServerOptions['logger'] {
  return { level };
}

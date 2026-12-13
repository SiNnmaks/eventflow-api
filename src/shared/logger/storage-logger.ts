import type { FastifyBaseLogger } from 'fastify';

export function logStorageOperation(
  logger: FastifyBaseLogger,
  aggregate: string,
  operation: string,
): void {
  logger.info(
    { storage: 'in-memory', aggregate, operation },
    'Repository operation',
  );
}

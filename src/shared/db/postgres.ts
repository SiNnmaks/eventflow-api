import { tracingChannel } from 'node:diagnostics_channel';
import postgres from 'postgres';
import type { Sql } from 'postgres';
import type { FastifyBaseLogger } from 'fastify';
import { currentRequestContext } from '../context/request-context.js';

interface PostgresQueryTrace {
  query: string | null;
  parameters: unknown[] | undefined;
  command: string | null;
  count: number | null;
  sent: number | null;
  complete: number | null;
  businessProcessId?: string;
  userId?: string;
  error?: Error;
}

const queryTrace = tracingChannel<PostgresQueryTrace>('postgres:query');
const queryCounts = new Map<string, number>();
let activeLogger: FastifyBaseLogger | undefined;
const activeClientLoggers = new Map<Sql, FastifyBaseLogger>();

function onQueryStart(message: unknown): void {
  const trace = message as PostgresQueryTrace;
  const context = currentRequestContext();
  trace.businessProcessId = context.businessProcessId;
  trace.userId = context.userId;
}

function onQueryEnd(message: unknown): void {
  const trace = message as PostgresQueryTrace;
  const logger = activeLogger;
  if (!logger) return;

  const businessProcessId = trace.businessProcessId ?? 'system';
  queryCounts.set(
    businessProcessId,
    (queryCounts.get(businessProcessId) ?? 0) + 1,
  );
  if (queryCounts.size > 10_000) {
    const oldestProcessId = queryCounts.keys().next().value;
    if (oldestProcessId) queryCounts.delete(oldestProcessId);
  }
  const contextBindings = {
    businessProcessId,
    ...(trace.userId ? { userId: trace.userId } : {}),
  };
  const durationMs =
    trace.sent === null || trace.complete === null
      ? undefined
      : Math.max(0, trace.complete - trace.sent);
  if (trace.error) {
    logger.error(
      {
        ...contextBindings,
        sql: trace.query,
        parameters: trace.parameters,
        durationMs,
        error: trace.error.message,
        sqlState: (trace.error as Error & { code?: string }).code,
      },
      'PostgreSQL query failed',
    );
    return;
  }
  logger.info(
    {
      ...contextBindings,
      sql: trace.query,
      parameters: trace.parameters,
      command: trace.command,
      rowCount: trace.count,
      durationMs,
    },
    'PostgreSQL query completed',
  );
}

function subscribeQueryTrace(): void {
  queryTrace.start.subscribe(onQueryStart);
  queryTrace.asyncEnd.subscribe(onQueryEnd);
}

function unsubscribeQueryTrace(): void {
  queryTrace.start.unsubscribe(onQueryStart);
  queryTrace.asyncEnd.unsubscribe(onQueryEnd);
}

export function createPostgresClient(
  databaseUrl: string,
  logger: FastifyBaseLogger,
): Sql {
  if (activeClientLoggers.size === 0) subscribeQueryTrace();
  const sql = postgres(databaseUrl, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 5,
    debug: true,
  });
  activeClientLoggers.set(sql, logger);
  activeLogger = logger;
  const end = sql.end.bind(sql);
  let ended = false;
  Object.defineProperty(sql, 'end', {
    configurable: true,
    value: async (...args: Parameters<Sql['end']>) => {
      try {
        return await end(...args);
      } finally {
        if (!ended) {
          ended = true;
          activeClientLoggers.delete(sql);
          activeLogger = [...activeClientLoggers.values()].pop();
          if (activeClientLoggers.size === 0) {
            unsubscribeQueryTrace();
          }
        }
      }
    },
  });
  return sql;
}

export function getSqlQueryCount(businessProcessId: string): number {
  return queryCounts.get(businessProcessId) ?? 0;
}

export function resetSqlQueryCount(businessProcessId: string): void {
  queryCounts.delete(businessProcessId);
}

export async function verifyDatabaseConnection(
  sql: Sql,
  logger?: FastifyBaseLogger,
): Promise<void> {
  try {
    await sql`SELECT now()`;
  } catch (error) {
    logger?.fatal({ err: error }, 'PostgreSQL connection verification failed');
    throw error;
  }
}

function isTransientTransactionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return code === '40001' || code === '40P01';
}

export async function withTransactionRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 2,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= maxRetries || !isTransientTransactionError(error))
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 * 2 ** attempt));
    }
  }
}

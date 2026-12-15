import { readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Fastify from 'fastify';
import type {
  FastifyError,
  FastifyInstance,
  FastifyPluginAsync,
  HookHandlerDoneFunction,
} from 'fastify';
import type { AppConfig } from './shared/config/env.js';
import { loadEnv } from './shared/config/env.js';
import { requestContext } from './shared/context/request-context.js';
import { createContainer } from './shared/di/container.js';
import type { RepositorySet } from './shared/di/container.js';
import { AppError } from './shared/errors/app-error.js';
import { loggerOptions } from './shared/logger/logger.js';
import type { LogStream } from './shared/logger/logger.js';

type PluginModule = Record<string, unknown>;

function getPlugin(module: PluginModule, filename: string): FastifyPluginAsync {
  const preferredExport =
    filename.endsWith('.routes.ts') || filename.endsWith('.routes.js')
      ? 'Routes'
      : 'Plugin';
  const namedPlugin = Object.entries(module).find(
    ([name, value]) =>
      name !== 'default' &&
      name.endsWith(preferredExport) &&
      typeof value === 'function',
  )?.[1];
  const plugin =
    typeof module.default === 'function'
      ? module.default
      : (namedPlugin ??
        Object.values(module).find((value) => typeof value === 'function'));

  if (typeof plugin !== 'function') {
    throw new TypeError(`No Fastify plugin export found in ${filename}`);
  }

  return plugin as FastifyPluginAsync;
}

async function loadModules(app: FastifyInstance): Promise<string[]> {
  const modulesDirectory = fileURLToPath(new URL('./modules', import.meta.url));
  const runtimeExtension = path.extname(fileURLToPath(import.meta.url));
  const moduleDirectories = (
    await readdir(modulesDirectory, { withFileTypes: true })
  )
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
  const loadedModules: string[] = [];

  for (const moduleName of moduleDirectories) {
    const modulePath = path.join(modulesDirectory, moduleName);
    const files = (await readdir(modulePath, { withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .filter((filename) => filename.endsWith(runtimeExtension))
      .filter(
        (filename) => !filename.endsWith('.d.ts') && !filename.endsWith('.map'),
      )
      .sort((left, right) => left.localeCompare(right));
    const pluginFiles = files.filter((filename) =>
      filename.endsWith('.plugin' + runtimeExtension),
    );
    const routeFiles = files.filter((filename) =>
      filename.endsWith('.routes' + runtimeExtension),
    );

    for (const filename of pluginFiles) {
      const importedModule = (await import(
        pathToFileURL(path.join(modulePath, filename)).href
      )) as PluginModule;
      const plugin = getPlugin(importedModule, filename);
      await plugin(app, {});
    }

    for (const filename of routeFiles) {
      const importedModule = (await import(
        pathToFileURL(path.join(modulePath, filename)).href
      )) as PluginModule;
      const routes = getPlugin(importedModule, filename);
      await app.register(routes, { prefix: `/api/v1/${moduleName}` });
    }

    if (pluginFiles.length > 0 || routeFiles.length > 0) {
      loadedModules.push(moduleName);
    }
  }

  return loadedModules;
}

export async function buildApp(
  config: AppConfig = loadEnv(),
  repositories: Partial<RepositorySet> = {},
  logStream?: LogStream,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: loggerOptions(config.LOG_LEVEL, logStream) });
  const requestDurations: number[] = [];
  const requestStarts = new WeakMap<object, number>();
  app.addHook('onRequest', (request, _reply, done) => {
    requestStarts.set(request, performance.now());
    done();
  });
  app.addHook('onResponse', (request, _reply, done) => {
    const started = requestStarts.get(request);
    if (started !== undefined) {
      requestDurations.push(performance.now() - started);
      if (requestDurations.length > 10_000) requestDurations.shift();
    }
    done();
  });
  const container = createContainer(app.log, config, repositories);
  app.decorate('container', container);
  app.decorate('services', container.services);
  if (container.sql) {
    app.addHook('onClose', async () => {
      await container.sql?.end();
    });
  }

  app.addHook('onRequest', (request, reply, done: HookHandlerDoneFunction) => {
    const processIdHeader = request.headers['x-business-process-id'];
    const userIdHeader = request.headers['x-user-id'];
    const businessProcessId = Array.isArray(processIdHeader)
      ? processIdHeader[0]
      : processIdHeader;
    const userId = Array.isArray(userIdHeader) ? userIdHeader[0] : userIdHeader;
    const context = {
      businessProcessId: businessProcessId || randomUUID(),
      ...(userId ? { userId } : {}),
    };

    requestContext.run(context, () => {
      reply.header('x-business-process-id', context.businessProcessId);
      if (
        (request.method === 'POST' || request.method === 'PATCH') &&
        request.url.startsWith('/api/v1/') &&
        (!userId || !isUuid(userId))
      ) {
        done(
          AppError.badRequest(
            'A valid x-user-id UUID header is required for write requests',
            'MISSING_USER_ID',
          ),
        );
        return;
      }
      done();
    });
  });

  app.setErrorHandler((error, request, reply) => {
    const businessProcessId =
      requestContext.getStore()?.businessProcessId ?? 'system';
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message, businessProcessId },
      });
    }

    if (isDatabaseUnavailable(error)) {
      request.log.error(
        { err: error, businessProcessId },
        'PostgreSQL is unavailable',
      );
      return reply.status(503).send({
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Database is temporarily unavailable',
          businessProcessId,
        },
      });
    }

    const fastifyError = error as FastifyError;
    const statusCode = fastifyError.validation
      ? 400
      : typeof fastifyError.statusCode === 'number' &&
          fastifyError.statusCode >= 400 &&
          fastifyError.statusCode <= 599
        ? fastifyError.statusCode
        : 500;
    const code =
      statusCode === 400
        ? 'VALIDATION_ERROR'
        : statusCode === 404
          ? 'ENTITY_NOT_FOUND'
          : statusCode === 503
            ? 'DATABASE_UNAVAILABLE'
            : 'INTERNAL_SERVER_ERROR';
    if (statusCode >= 500)
      request.log.error({ err: error }, 'Unhandled request error');
    return reply.status(statusCode).send({
      error: {
        code,
        message:
          statusCode < 500
            ? fastifyError.message
            : 'An unexpected error occurred',
        businessProcessId,
      },
    });
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({
      error: {
        code: 'ENTITY_NOT_FOUND',
        message: 'Route was not found',
        businessProcessId:
          requestContext.getStore()?.businessProcessId ?? 'system',
      },
    }),
  );

  await loadModules(app);
  app.get('/version', async () => ({
    service: 'eventflow-api',
    version: config.APP_VERSION,
    commitSha: config.APP_COMMIT_SHA,
    environment: config.NODE_ENV,
  }));
  app.get('/internal/perf', async () => {
    const ordered = [...requestDurations].sort((left, right) => left - right);
    const percentile = (fraction: number) =>
      ordered.length
        ? ordered[
            Math.min(
              ordered.length - 1,
              Math.ceil(ordered.length * fraction) - 1,
            )
          ]
        : 0;
    const memory = process.memoryUsage();
    return {
      requestCount: ordered.length,
      requestLatencyMs: {
        p50: percentile(0.5),
        p95: percentile(0.95),
        p99: percentile(0.99),
      },
      poolWaitMs: null,
      poolWaitNote:
        'postgres.js does not expose pool acquisition duration through its public API',
      memory: { rss: memory.rss, heapUsed: memory.heapUsed },
    };
  });
  app.get('/health', async (_request, reply) => {
    const uptimeSec = Math.floor(process.uptime());
    if (config.STORAGE_MODE === 'memory') {
      return { status: 'ok', db: { reachable: true, latencyMs: 0 }, uptimeSec };
    }
    const started = Date.now();
    try {
      await container.sql!`SELECT now()`;
      return {
        status: 'ok',
        db: { reachable: true, latencyMs: Date.now() - started },
        uptimeSec,
      };
    } catch {
      return reply.status(503).send({
        status: 'degraded',
        db: { reachable: false, latencyMs: null },
        uptimeSec,
      });
    }
  });

  app.get('/api/v1/analytics/venues-summary', async () => {
    if (!container.sql) return [];
    return container.sql`
      SELECT v.id AS "venueId", v.name,
        count(b.id)::int AS "bookingCount",
        count(b.id) FILTER (WHERE b.status = 'confirmed')::int AS "confirmedCount",
        coalesce(sum(b.total_cents) FILTER (WHERE b.status = 'confirmed'), 0)::bigint AS "revenueCents"
      FROM venues v LEFT JOIN bookings b ON b.venue_id = v.id
      GROUP BY v.id, v.name ORDER BY v.name
    `;
  });

  return app;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function isDatabaseUnavailable(error: unknown): boolean {
  const visited = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !visited.has(current)) {
    visited.add(current);
    const candidate = current as { code?: unknown; cause?: unknown };
    if (
      candidate.code === 'ECONNREFUSED' ||
      candidate.code === 'ENOTFOUND' ||
      candidate.code === 'ETIMEDOUT' ||
      candidate.code === 'CONNECTION_ENDED' ||
      candidate.code === 'CONNECTION_DESTROYED' ||
      (typeof candidate.code === 'string' &&
        (candidate.code.startsWith('08') || candidate.code === '57P01'))
    ) {
      return true;
    }
    current = candidate.cause;
  }
  return false;
}

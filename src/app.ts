import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Fastify from 'fastify';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { AppConfig } from './shared/config/env.js';
import { loadEnv } from './shared/config/env.js';
import { AppError } from './shared/errors/app-error.js';
import { loggerOptions } from './shared/logger/logger.js';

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
): Promise<FastifyInstance> {
  const app = Fastify({ logger: loggerOptions(config.LOG_LEVEL) });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message },
      });
    }

    request.log.error({ err: error }, 'Unhandled request error');
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    });
  });

  const loadedModules = await loadModules(app);
  app.get('/health', async () => ({ status: 'ok', modules: loadedModules }));

  return app;
}

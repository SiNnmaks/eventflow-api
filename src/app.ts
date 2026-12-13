import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { bookingsRoutes } from './modules/bookings/index.js';
import { eventsRoutes } from './modules/events/index.js';
import { servicesRoutes } from './modules/services/index.js';
import { venuesRoutes } from './modules/venues/index.js';
import { AppError } from './shared/errors/app-error.js';
import { loggerOptions } from './shared/logger/logger.js';

const modules = [
  { name: 'venues', routes: venuesRoutes },
  { name: 'services', routes: servicesRoutes },
  { name: 'events', routes: eventsRoutes },
  { name: 'bookings', routes: bookingsRoutes },
] as const;

export function buildApp(options: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger === false ? false : loggerOptions(),
  });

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

  app.get('/health', async () => ({
    status: 'ok',
    modules: modules.map(({ name }) => name),
  }));

  for (const { name, routes } of modules) {
    void app.register(routes, { prefix: `/${name}` });
  }

  return app;
}

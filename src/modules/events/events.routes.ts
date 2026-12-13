import type { FastifyPluginAsync } from 'fastify';

export const eventsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async () => ({ module: 'events', status: 'ok' }));
};

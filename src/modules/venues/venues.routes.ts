import type { FastifyPluginAsync } from 'fastify';

export const venuesRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async () => ({ module: 'venues', status: 'ok' }));
};

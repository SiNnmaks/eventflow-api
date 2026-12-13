import type { FastifyPluginAsync } from 'fastify';

export const servicesRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async () => ({ module: 'services', status: 'ok' }));
};

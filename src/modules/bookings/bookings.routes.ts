import type { FastifyPluginAsync } from 'fastify';

export const bookingsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async () => ({ module: 'bookings', status: 'ok' }));
};

import type { FastifyPluginAsync } from 'fastify';
import type { CreateServiceInput } from './services.types.js';

export const servicesRoutes: FastifyPluginAsync = async (app) => {
  app.post<{ Body: CreateServiceInput }>(
    '/',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'category', 'priceType', 'priceCents'],
          properties: {
            name: { type: 'string', minLength: 1 },
            category: { type: 'string', minLength: 1 },
            priceType: { type: 'string', enum: ['fixed', 'hourly'] },
            priceCents: { type: 'integer', minimum: 0 },
          },
        },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await app.services.services.create(request.body)),
  );

  app.get('/', async () => app.services.services.list());
};

import type { FastifyPluginAsync } from 'fastify';
import type { CreateVenueInput } from './venues.types.js';

export const venuesRoutes: FastifyPluginAsync = async (app) => {
  app.post<{ Body: CreateVenueInput }>(
    '/',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'capacity', 'hourlyRateCents'],
          properties: {
            name: { type: 'string', minLength: 1 },
            capacity: { type: 'integer', minimum: 1 },
            hourlyRateCents: { type: 'integer', minimum: 0 },
            isActive: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await app.services.venues.create(request.body)),
  );

  app.get('/', async () => app.services.venues.list());
};

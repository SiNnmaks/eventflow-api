import type { FastifyPluginAsync } from 'fastify';
import type { CreateEventInput, EventStatus } from './events.types.js';

export const eventsRoutes: FastifyPluginAsync = async (app) => {
  app.post<{ Body: CreateEventInput }>(
    '/',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'title',
            'startTime',
            'endTime',
            'expectedGuests',
            'budgetCents',
          ],
          properties: {
            title: { type: 'string', minLength: 1 },
            startTime: { type: 'string', format: 'date-time' },
            endTime: { type: 'string', format: 'date-time' },
            expectedGuests: { type: 'integer', minimum: 1 },
            budgetCents: { type: 'integer', minimum: 0 },
          },
        },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await app.services.events.create(request.body)),
  );

  app.get('/', async () => app.services.events.list());

  app.patch<{ Params: { id: string }; Body: { status: EventStatus } }>(
    '/:id/status',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', format: 'uuid' } },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['status'],
          properties: {
            status: {
              type: 'string',
              enum: ['draft', 'planned', 'active', 'completed', 'cancelled'],
            },
          },
        },
      },
    },
    async (request) =>
      app.services.events.updateStatus(request.params.id, request.body.status),
  );
};

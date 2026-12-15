import type { FastifyPluginAsync } from 'fastify';
import type { CreateBookingInput } from './bookings.types.js';

function idempotencyKey(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export const bookingsRoutes: FastifyPluginAsync = async (app) => {
  app.post<{ Body: CreateBookingInput }>(
    '/',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['eventId', 'venueId', 'serviceIds'],
          properties: {
            eventId: { type: 'string', format: 'uuid' },
            venueId: { type: 'string', format: 'uuid' },
            serviceIds: {
              type: 'array',
              uniqueItems: true,
              items: { type: 'string', format: 'uuid' },
            },
          },
        },
        headers: {
          type: 'object',
          properties: { 'idempotency-key': { type: 'string', minLength: 1 } },
          additionalProperties: true,
        },
      },
    },
    async (request, reply) => {
      const result = await app.services.bookings.create(
        request.body,
        idempotencyKey(request.headers['idempotency-key']),
      );
      return reply.code(result.statusCode).send(result.body);
    },
  );

  app.get<{
    Querystring: {
      status?: 'pending' | 'confirmed' | 'cancelled';
      limit?: number;
    };
  }>(
    '/',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            status: {
              type: 'string',
              enum: ['pending', 'confirmed', 'cancelled'],
            },
            limit: { type: 'integer', minimum: 1, maximum: 1000 },
          },
          additionalProperties: false,
        },
      },
    },
    async (request) => app.services.bookings.list(request.query),
  );

  app.post<{ Params: { id: string } }>(
    '/:id/confirm',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', format: 'uuid' } },
        },
        headers: {
          type: 'object',
          properties: { 'idempotency-key': { type: 'string', minLength: 1 } },
          additionalProperties: true,
        },
      },
    },
    async (request, reply) => {
      const result = await app.services.bookings.confirm(
        request.params.id,
        idempotencyKey(request.headers['idempotency-key']),
      );
      return reply.code(result.statusCode).send(result.body);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/:id/cancel',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', format: 'uuid' } },
        },
      },
    },
    async (request) => app.services.bookings.cancel(request.params.id),
  );
};

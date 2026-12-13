import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { loadEnv } from '../../src/shared/config/env.js';

const userId = '7b9e7d1c-c67b-4ab1-8c01-34d54c5c04c2';
const processId = '3c4da1c7-9ae6-4874-9335-32e2ec98a844';
const headers = { 'x-user-id': userId };

describe('in-memory prototype HTTP flows', () => {
  let app: FastifyInstance;
  let logOutput: string;

  beforeEach(async () => {
    logOutput = '';
    app = await buildApp(
      { ...loadEnv(), LOG_LEVEL: 'info' },
      {},
      { write: (message) => (logOutput += message) },
    );
  });

  afterEach(async () => {
    await app.close();
  });

  async function createVenue(capacity = 100) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/venues',
      headers,
      payload: { name: 'Riverside Hall', capacity, hourlyRateCents: 1000 },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; capacity: number };
  }

  async function createEvent(
    expectedGuests = 50,
    startTime = '2030-05-01T10:00:00.000Z',
  ) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers,
      payload: {
        title: 'Launch event',
        startTime,
        endTime: new Date(Date.parse(startTime) + 2 * 3_600_000).toISOString(),
        expectedGuests,
        budgetCents: 100_000,
      },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; status: string };
  }

  async function createService(
    priceType: 'fixed' | 'hourly',
    priceCents: number,
  ) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/services',
      headers,
      payload: {
        name: `Service ${priceCents}`,
        category: 'event',
        priceType,
        priceCents,
      },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string };
  }

  async function createBooking(
    eventId: string,
    venueId: string,
    serviceIds: string[] = [],
  ) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers,
      payload: { eventId, venueId, serviceIds },
    });
  }

  it('creates venues, services, events, and a discounted booking with price snapshots', async () => {
    const venue = await createVenue();
    const firstService = await createService('fixed', 1000);
    const secondService = await createService('hourly', 500);
    const thirdService = await createService('fixed', 250);
    const event = await createEvent();

    const created = await createBooking(event.id, venue.id, [
      firstService.id,
      secondService.id,
      thirdService.id,
    ]);
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      eventId: event.id,
      venueId: venue.id,
      status: 'pending',
      venueRateSnapshotCents: 1000,
      discountPercent: 10,
      totalCents: 3825,
      services: [
        {
          serviceId: firstService.id,
          unitPriceSnapshotCents: 1000,
          pricingTypeSnapshot: 'fixed',
        },
        {
          serviceId: secondService.id,
          unitPriceSnapshotCents: 500,
          pricingTypeSnapshot: 'hourly',
        },
        {
          serviceId: thirdService.id,
          unitPriceSnapshotCents: 250,
          pricingTypeSnapshot: 'fixed',
        },
      ],
    });

    const [venues, services, events, bookings] = await Promise.all([
      app.inject({ method: 'GET', url: '/api/v1/venues' }),
      app.inject({ method: 'GET', url: '/api/v1/services' }),
      app.inject({ method: 'GET', url: '/api/v1/events' }),
      app.inject({ method: 'GET', url: '/api/v1/bookings' }),
    ]);
    expect(venues.json()).toHaveLength(1);
    expect(services.json()).toHaveLength(3);
    expect(events.json()).toHaveLength(1);
    expect(bookings.json()).toHaveLength(1);
  });

  it('rejects an event that exceeds venue capacity with 422', async () => {
    const venue = await createVenue(10);
    const event = await createEvent(11);
    const response = await createBooking(event.id, venue.id);

    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe('CAPACITY_EXCEEDED');
  });

  it('requires event endTime to be after startTime', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers,
      payload: {
        title: 'Invalid interval',
        startTime: '2030-05-01T12:00:00.000Z',
        endTime: '2030-05-01T10:00:00.000Z',
        expectedGuests: 10,
        budgetCents: 1000,
      },
    });
    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe('INVALID_TIME_RANGE');
  });

  it('confirms a booking and rejects overlapping confirmed venue slots', async () => {
    const venue = await createVenue();
    const firstEvent = await createEvent();
    const secondEvent = await createEvent(40, '2030-05-01T11:00:00.000Z');
    const firstBooking = await createBooking(firstEvent.id, venue.id);
    const secondBooking = await createBooking(secondEvent.id, venue.id);

    const confirmation = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${firstBooking.json().id}/confirm`,
      headers,
    });
    expect(confirmation.statusCode).toBe(200);
    expect(confirmation.json().status).toBe('confirmed');

    const conflict = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${secondBooking.json().id}/confirm`,
      headers,
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe('VENUE_SLOT_CONFLICT');
  });

  it('cancels pending bookings when their event is cancelled', async () => {
    const venue = await createVenue();
    const event = await createEvent();
    const booking = await createBooking(event.id, venue.id);

    const cancellation = await app.inject({
      method: 'PATCH',
      url: `/api/v1/events/${event.id}/status`,
      headers,
      payload: { status: 'cancelled' },
    });
    expect(cancellation.statusCode).toBe(200);
    expect(cancellation.json().status).toBe('cancelled');

    const bookings = await app.inject({
      method: 'GET',
      url: '/api/v1/bookings',
    });
    expect(bookings.json()[0].id).toBe(booking.json().id);
    expect(bookings.json()[0].status).toBe('cancelled');
  });

  it('supports cancelling a booking directly', async () => {
    const venue = await createVenue();
    const event = await createEvent();
    const booking = await createBooking(event.id, venue.id);
    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${booking.json().id}/cancel`,
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe('cancelled');
  });

  it('replays idempotent responses and rejects a changed payload for the same key', async () => {
    const venue = await createVenue();
    const event = await createEvent();
    const request = {
      method: 'POST' as const,
      url: '/api/v1/bookings',
      headers: { ...headers, 'idempotency-key': 'booking-create-1' },
      payload: { eventId: event.id, venueId: venue.id, serviceIds: [] },
    };

    const first = await app.inject(request);
    const replay = await app.inject(request);
    expect(first.statusCode).toBe(201);
    expect(replay.statusCode).toBe(201);
    expect(replay.json().id).toBe(first.json().id);

    const changedPayload = await app.inject({
      ...request,
      payload: { ...request.payload, serviceIds: [crypto.randomUUID()] },
    });
    expect(changedPayload.statusCode).toBe(422);
    expect(changedPayload.json().error.code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    const confirmUrl = `/api/v1/bookings/${first.json().id}/confirm`;
    const confirmRequest = {
      method: 'POST' as const,
      url: confirmUrl,
      headers: { ...headers, 'idempotency-key': 'booking-confirm-1' },
    };
    const confirmed = await app.inject(confirmRequest);
    const confirmedReplay = await app.inject(confirmRequest);
    expect(confirmed.statusCode).toBe(200);
    expect(confirmedReplay.statusCode).toBe(200);
    expect(confirmedReplay.json()).toEqual(confirmed.json());
  });

  it('requires x-user-id and correlates responses and logs with businessProcessId', async () => {
    const rejected = await app.inject({
      method: 'POST',
      url: '/api/v1/venues',
      payload: { name: 'Missing owner', capacity: 10, hourlyRateCents: 0 },
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().error.code).toBe('MISSING_USER_ID');
    expect(rejected.headers['x-business-process-id']).toBeDefined();

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/venues',
      headers: { ...headers, 'x-business-process-id': processId },
      payload: { name: 'Traced Hall', capacity: 20, hourlyRateCents: 500 },
    });
    expect(response.statusCode).toBe(201);
    expect(response.headers['x-business-process-id']).toBe(processId);
    expect(logOutput).toContain(`"businessProcessId":"${processId}"`);
    expect(logOutput).toContain(`"userId":"${userId}"`);
  });
});

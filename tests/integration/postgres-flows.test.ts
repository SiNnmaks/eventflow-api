import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import postgres from 'postgres';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import type { AppConfig } from '../../src/shared/config/env.js';
import {
  getSqlQueryCount,
  resetSqlQueryCount,
  verifyDatabaseConnection,
} from '../../src/shared/db/postgres.js';

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgres://eventflow:eventflow@localhost:5439/eventflow_test';
const userId = '7b9e7d1c-c67b-4ab1-8c01-34d54c5c04c2';
const requestHeaders = { 'x-user-id': userId };
const testSql = postgres(databaseUrl, { max: 1 });
const config: AppConfig = {
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: 0,
  LOG_LEVEL: 'silent',
  STORAGE_MODE: 'postgres',
  DATABASE_URL: databaseUrl,
  APP_VERSION: '1.0.0',
  APP_COMMIT_SHA: 'unknown',
};

describe('PostgreSQL integration flows', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const migrationUrl = new URL(
      '../../migrations/structural/001_init_tables.sql',
      import.meta.url,
    );
    const migration = await readFile(migrationUrl, 'utf8');
    for (const statement of migration
      .split(';')
      .map((sql) => sql.trim())
      .filter(Boolean)) {
      await testSql.unsafe(statement);
    }
  });

  beforeEach(async () => {
    await testSql`TRUNCATE TABLE idempotency_keys, booking_services, bookings, events, services, venues CASCADE`;
    app = await buildApp(config);
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await testSql.end();
  });

  async function createVenue(capacity = 100, hourlyRateCents = 1000) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/venues',
      headers: requestHeaders,
      payload: { name: 'Integration Hall', capacity, hourlyRateCents },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string };
  }

  async function createService(
    priceType: 'fixed' | 'hourly',
    priceCents: number,
  ) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/services',
      headers: requestHeaders,
      payload: {
        name: `Service ${priceCents}`,
        category: 'event',
        priceType,
        priceCents,
      },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as {
      id: string;
      priceCents: number;
      priceType: 'fixed' | 'hourly';
    };
  }

  async function createEvent(
    startTime = '2031-06-01T10:00:00.000Z',
    expectedGuests = 50,
  ) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers: requestHeaders,
      payload: {
        title: 'PostgreSQL event',
        startTime,
        endTime: new Date(Date.parse(startTime) + 2 * 3_600_000).toISOString(),
        expectedGuests,
        budgetCents: 100_000,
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
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: requestHeaders,
      payload: { eventId, venueId, serviceIds },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; status: string };
  }

  async function confirmBooking(id: string, key?: string) {
    return app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${id}/confirm`,
      headers: {
        ...requestHeaders,
        ...(key ? { 'idempotency-key': key } : {}),
      },
    });
  }

  it('persists and confirms an end-to-end booking with snapshots and discount', async () => {
    await verifyDatabaseConnection(app.container.sql!, app.log);
    const venue = await createVenue();
    const items = [
      await createService('fixed', 1000),
      await createService('hourly', 500),
      await createService('fixed', 250),
    ];
    const event = await createEvent();
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { ...requestHeaders, 'idempotency-key': 'e2e-booking' },
      payload: {
        eventId: event.id,
        venueId: venue.id,
        serviceIds: items.map((item) => item.id),
      },
    });

    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      status: 'pending',
      venueRateSnapshotCents: 1000,
      discountPercent: 10,
      totalCents: 3825,
    });
    expect(
      created
        .json()
        .services.map(
          (service: {
            serviceId: string;
            unitPriceSnapshotCents: number;
            pricingTypeSnapshot: string;
          }) => [
            service.serviceId,
            service.unitPriceSnapshotCents,
            service.pricingTypeSnapshot,
          ],
        ),
    ).toEqual(items.map((item) => [item.id, item.priceCents, item.priceType]));

    const confirmed = await confirmBooking(created.json().id, 'e2e-confirm');
    const confirmedReplay = await confirmBooking(
      created.json().id,
      'e2e-confirm',
    );
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json().status).toBe('confirmed');
    expect(confirmedReplay.json()).toEqual(confirmed.json());

    const events = await app.inject({ method: 'GET', url: '/api/v1/events' });
    expect(events.json()[0].status).toBe('planned');
  });

  it('prevents sequential and concurrent overbooking of the same venue', async () => {
    const venue = await createVenue();
    const firstEvent = await createEvent();
    const overlappingEvent = await createEvent('2031-06-01T11:00:00.000Z');
    const firstBooking = await createBooking(firstEvent.id, venue.id);
    const overlappingBooking = await createBooking(
      overlappingEvent.id,
      venue.id,
    );
    expect((await confirmBooking(firstBooking.id)).statusCode).toBe(200);
    expect((await confirmBooking(overlappingBooking.id)).statusCode).toBe(409);

    const concurrentVenue = await createVenue();
    const concurrentEvents = [await createEvent(), await createEvent()];
    const concurrentBookings = await Promise.all(
      concurrentEvents.map((event) =>
        createBooking(event.id, concurrentVenue.id),
      ),
    );
    const concurrentResults = await Promise.all(
      concurrentBookings.map((booking) => confirmBooking(booking.id)),
    );
    expect(
      concurrentResults.map((response) => response.statusCode).sort(),
    ).toEqual([200, 409]);
  });

  it('stores idempotency results and rejects a changed request body', async () => {
    const firstVenue = await createVenue();
    const secondVenue = await createVenue();
    const event = await createEvent();
    const request = {
      method: 'POST' as const,
      url: '/api/v1/bookings',
      headers: { ...requestHeaders, 'idempotency-key': 'db-idempotency' },
      payload: { eventId: event.id, venueId: firstVenue.id, serviceIds: [] },
    };
    const first = await app.inject(request);
    const replay = await app.inject(request);
    expect(first.statusCode).toBe(201);
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual(first.json());

    const conflict = await app.inject({
      ...request,
      payload: { ...request.payload, venueId: secondVenue.id },
    });
    expect(conflict.statusCode).toBe(422);
    expect(conflict.json().error.code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    const [counts] = await testSql`
      SELECT
        (SELECT count(*)::int FROM bookings) AS bookings,
        (SELECT count(*)::int FROM idempotency_keys) AS keys
    `;
    expect(counts?.bookings).toBe(1);
    expect(counts?.keys).toBe(1);
  });

  it('creates one booking for concurrent requests with the same idempotency key', async () => {
    const venue = await createVenue();
    const event = await createEvent();
    const request = {
      method: 'POST' as const,
      url: '/api/v1/bookings',
      headers: { ...requestHeaders, 'idempotency-key': 'concurrent-booking' },
      payload: { eventId: event.id, venueId: venue.id, serviceIds: [] },
    };

    const [first, second] = await Promise.all([
      app.inject(request),
      app.inject(request),
    ]);
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(second.json()).toEqual(first.json());

    const [counts] = await testSql`
      SELECT count(*)::int AS bookings FROM bookings
      WHERE event_id = ${event.id}
    `;
    expect(counts?.bookings).toBe(1);
  });

  it('cascades event cancellation and releases the venue slot', async () => {
    const venue = await createVenue();
    const event = await createEvent();
    const booking = await createBooking(event.id, venue.id);
    expect((await confirmBooking(booking.id)).statusCode).toBe(200);

    const cancellation = await app.inject({
      method: 'PATCH',
      url: `/api/v1/events/${event.id}/status`,
      headers: requestHeaders,
      payload: { status: 'cancelled' },
    });
    expect(cancellation.statusCode).toBe(200);
    const [storedBooking] =
      await testSql`SELECT status FROM bookings WHERE id = ${booking.id}`;
    expect(storedBooking?.status).toBe('cancelled');

    const nextEvent = await createEvent();
    const nextBooking = await createBooking(nextEvent.id, venue.id);
    expect((await confirmBooking(nextBooking.id)).statusCode).toBe(200);
  });

  it('loads booking services in a fixed batch without N+1 queries', async () => {
    const venue = await createVenue();
    const services = await Promise.all([
      createService('fixed', 1000),
      createService('hourly', 200),
      createService('fixed', 300),
    ]);
    for (let index = 0; index < 5; index += 1) {
      const event = await createEvent(
        `2031-06-${String(index + 1).padStart(2, '0')}T10:00:00.000Z`,
      );
      await createBooking(
        event.id,
        venue.id,
        services.map((service) => service.id),
      );
    }

    const businessProcessId = randomUUID();
    resetSqlQueryCount(businessProcessId);
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/bookings',
      headers: { 'x-business-process-id': businessProcessId },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toHaveLength(5);
    expect(response.json()[0].services).toHaveLength(3);
    expect(getSqlQueryCount(businessProcessId)).toBe(2);
  });

  it('returns a traced 503 when the configured database pool has ended', async () => {
    const businessProcessId = randomUUID();
    await app.container.sql?.end();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/venues',
      headers: { 'x-business-process-id': businessProcessId },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error).toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
      businessProcessId,
    });
  });
});

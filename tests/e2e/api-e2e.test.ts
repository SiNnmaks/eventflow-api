import { readFile } from 'node:fs/promises';
import postgres from 'postgres';
import type { FastifyInstance } from 'fastify';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { buildApp } from '../../src/app.js';
import type { AppConfig } from '../../src/shared/config/env.js';

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgres://eventflow:eventflow@localhost:5439/eventflow_test';
const userId = '7b9e7d1c-c67b-4ab1-8c01-34d54c5c04c2';
const sql = postgres(databaseUrl, { max: 1 });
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

describe('EventFlow HTTP E2E', () => {
  let app: FastifyInstance;
  let baseUrl: string;

  beforeAll(async () => {
    const migration = await readFile(
      new URL(
        '../../migrations/structural/001_init_tables.sql',
        import.meta.url,
      ),
      'utf8',
    );
    for (const statement of migration
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean))
      await sql.unsafe(statement);
    await sql.unsafe(
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bookings_venue_status ON bookings (venue_id, status)',
    );
  });

  beforeEach(async () => {
    await sql`TRUNCATE TABLE idempotency_keys, booking_services, bookings, events, services, venues CASCADE`;
    app = await buildApp(config);
    baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await sql.end();
  });

  it('runs the complete booking flow over HTTP and persists each state', async () => {
    const version = await fetch(`${baseUrl}/version`);
    expect(version.status).toBe(200);
    expect(await version.json()).toMatchObject({
      service: 'eventflow-api',
      version: '1.0.0',
    });
    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);
    const headers = { 'x-user-id': userId };
    const request = async (path: string, init: RequestInit = {}) =>
      fetch(`${baseUrl}${path}`, {
        ...init,
        headers: {
          ...headers,
          ...(init.body ? { 'content-type': 'application/json' } : {}),
          ...init.headers,
        },
      });
    const venueResponse = await request('/api/v1/venues', {
      method: 'POST',
      body: JSON.stringify({
        name: 'E2E Hall',
        capacity: 100,
        hourlyRateCents: 1000,
      }),
    });
    expect(venueResponse.status).toBe(201);
    const venue = (await venueResponse.json()) as { id: string };

    const services = await Promise.all(
      [1, 2, 3].map(async (number) => {
        const response = await request('/api/v1/services', {
          method: 'POST',
          body: JSON.stringify({
            name: `Service ${number}`,
            category: 'event',
            priceType: 'fixed',
            priceCents: 100,
          }),
        });
        expect(response.status).toBe(201);
        return response.json() as Promise<{ id: string }>;
      }),
    );

    const eventResponse = await request('/api/v1/events', {
      method: 'POST',
      body: JSON.stringify({
        title: 'E2E event',
        startTime: '2031-06-01T10:00:00.000Z',
        endTime: '2031-06-01T12:00:00.000Z',
        expectedGuests: 50,
        budgetCents: 100000,
      }),
    });
    expect(eventResponse.status).toBe(201);
    const event = (await eventResponse.json()) as { id: string };
    const bookingPayload = {
      eventId: event.id,
      venueId: venue.id,
      serviceIds: services.map((service) => service.id),
    };
    const createBooking = () =>
      request('/api/v1/bookings', {
        method: 'POST',
        headers: { 'idempotency-key': 'e2e-create-booking' },
        body: JSON.stringify(bookingPayload),
      });
    const created = await createBooking();
    const createdBody = (await created.json()) as {
      id: string;
      status: string;
    };
    expect(created.status).toBe(201);
    expect(created.headers.get('x-business-process-id')).toBeTruthy();
    const replay = await createBooking();
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(createdBody);

    const confirm = await request(
      `/api/v1/bookings/${createdBody.id}/confirm`,
      {
        method: 'POST',
        headers: { 'idempotency-key': 'e2e-confirm-booking' },
      },
    );
    expect(confirm.status, await confirm.clone().text()).toBe(200);
    const [confirmedRows] = await sql<
      Array<{
        status: string;
        venue_rate_snapshot_cents: number;
        discount_percent: number;
        total_cents: number;
      }>
    >`
      SELECT status, venue_rate_snapshot_cents, discount_percent, total_cents
      FROM bookings
      WHERE id = ${createdBody.id}
    `;
    const serviceSnapshots = await sql<Array<{ service_id: string }>>`
      SELECT service_id FROM booking_services WHERE booking_id = ${createdBody.id}
    `;
    const [plannedRows] =
      await sql`SELECT status FROM events WHERE id = ${event.id}`;
    expect(confirmedRows).toMatchObject({
      status: 'confirmed',
      venue_rate_snapshot_cents: 1000,
      discount_percent: 10,
      total_cents: 2070,
    });
    expect(serviceSnapshots).toHaveLength(3);
    expect(plannedRows?.status).toBe('planned');

    const overlapResponse = await request('/api/v1/events', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Overlapping event',
        startTime: '2031-06-01T11:00:00.000Z',
        endTime: '2031-06-01T13:00:00.000Z',
        expectedGuests: 50,
        budgetCents: 100000,
      }),
    });
    const overlapEvent = (await overlapResponse.json()) as { id: string };
    const overlapBooking = await request('/api/v1/bookings', {
      method: 'POST',
      body: JSON.stringify({
        eventId: overlapEvent.id,
        venueId: venue.id,
        serviceIds: [],
      }),
    });
    const overlapBookingBody = (await overlapBooking.json()) as { id: string };
    const overlapConfirm = await request(
      `/api/v1/bookings/${overlapBookingBody.id}/confirm`,
      { method: 'POST' },
    );
    expect(overlapConfirm.status).toBe(409);

    const cancellation = await request(`/api/v1/events/${event.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' }),
    });
    expect(cancellation.status).toBe(200);
    const [cancelledBooking] =
      await sql`SELECT status FROM bookings WHERE id = ${createdBody.id}`;
    expect(cancelledBooking?.status).toBe('cancelled');

    const missingUser = await fetch(`${baseUrl}/api/v1/venues`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'No user',
        capacity: 10,
        hourlyRateCents: 0,
      }),
    });
    expect(missingUser.status).toBe(400);
    expect(missingUser.headers.get('x-business-process-id')).toBeTruthy();
    await app.container.sql?.end();
    const unavailable = await fetch(`${baseUrl}/api/v1/venues`);
    expect(unavailable.status).toBe(503);
  });
});

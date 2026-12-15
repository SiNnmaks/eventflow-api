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
import { buildApp } from '../../src/app.js';
import type { AppConfig } from '../../src/shared/config/env.js';
import { withTransactionRetry } from '../../src/shared/db/postgres.js';
import type { IdempotencyWrite } from '../../src/shared/di/idempotency.repo.js';
import type { FastifyInstance } from 'fastify';

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgres://eventflow:eventflow@localhost:5439/eventflow_test';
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
const organizerId = '7b9e7d1c-c67b-4ab1-8c01-34d54c5c04c2';

describe('PostgreSQL repositories', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const migration = await readFile(
      new URL(
        '../../migrations/structural/001_init_tables.sql',
        import.meta.url,
      ),
      'utf8',
    );
    const setup = await (
      await import('postgres')
    ).default(databaseUrl, { max: 1 });
    try {
      for (const statement of migration
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)) {
        await setup.unsafe(statement);
      }
    } finally {
      await setup.end();
    }
  });

  beforeEach(async () => {
    const setup = await (
      await import('postgres')
    ).default(databaseUrl, { max: 1 });
    await setup`TRUNCATE TABLE idempotency_keys, booking_services, bookings, events, services, venues CASCADE`;
    await setup.end();
    app = await buildApp(config);
  });

  afterEach(async () => app.close());
  afterAll(async () => undefined);

  async function fixture() {
    const repos = app.container.repositories;
    const venue = await repos.venues.create({
      name: 'Repository hall',
      capacity: 100,
      hourlyRateCents: 1000,
    });
    const event = await repos.events.create(
      {
        title: 'Repository event',
        startTime: '2031-06-01T10:00:00.000Z',
        endTime: '2031-06-01T12:00:00.000Z',
        expectedGuests: 50,
        budgetCents: 100000,
      },
      organizerId,
    );
    const booking = await repos.bookings.create({
      eventId: event.id,
      venueId: venue.id,
      status: 'pending',
      venueRateSnapshotCents: venue.hourlyRateCents,
      discountPercent: 0,
      totalCents: 2000,
      services: [],
    });
    return { repos, venue, event, booking };
  }

  it('serializes concurrent confirmations and rejects venue overbooking', async () => {
    const { repos, venue, event, booking } = await fixture();
    const overlapping = await repos.events.create(
      {
        title: 'Concurrent overlap',
        startTime: '2031-06-01T11:00:00.000Z',
        endTime: '2031-06-01T13:00:00.000Z',
        expectedGuests: 50,
        budgetCents: 100000,
      },
      organizerId,
    );
    const second = await repos.bookings.create({
      eventId: overlapping.id,
      venueId: venue.id,
      status: 'pending',
      venueRateSnapshotCents: venue.hourlyRateCents,
      discountPercent: 0,
      totalCents: 2000,
      services: [],
    });
    const outcomes = await Promise.allSettled([
      repos.bookings.confirm(booking.id),
      repos.bookings.confirm(second.id),
    ]);
    expect(
      outcomes.filter((outcome) => outcome.status === 'fulfilled'),
    ).toHaveLength(1);
    const rejected = outcomes.find((outcome) => outcome.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason.statusCode).toBe(
      409,
    );
    expect((await repos.events.findById(event.id))?.status).toBe('planned');
  });

  it('uses ON CONFLICT to make concurrent idempotent creates return one booking', async () => {
    const { repos, venue, event } = await fixture();
    const existing = await repos.bookings.findByEventId(event.id);
    await repos.bookings.updateStatus(existing[0]!.id, 'cancelled');
    const write: IdempotencyWrite = {
      idempotencyKey: 'repository-idempotent',
      endpoint: 'POST /api/v1/bookings',
      requestBody: { eventId: event.id },
      statusCode: 201,
    };
    const input = {
      eventId: event.id,
      venueId: venue.id,
      status: 'pending' as const,
      venueRateSnapshotCents: venue.hourlyRateCents,
      discountPercent: 0,
      totalCents: 2000,
      services: [],
    };
    const results = await Promise.all([
      repos.bookings.create(input, write),
      repos.bookings.create(input, write),
    ]);
    expect(results[0]?.id).toBe(results[1]?.id);
    const records = await repos.bookings.findByEventId(event.id);
    expect(
      records.filter((record) => record.status === 'pending'),
    ).toHaveLength(1);
  });

  it('loads a group of services with one repository batch query', async () => {
    const repo = app.container.repositories.services;
    const services = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        repo.create({
          name: `Service ${index}`,
          category: 'event',
          priceType: 'fixed',
          priceCents: index,
        }),
      ),
    );
    expect(
      await repo.findByIds(services.map((service) => service.id)),
    ).toHaveLength(5);
  });

  it('cascades cancellation through the PostgreSQL event repository and retries transient transactions', async () => {
    const { repos, event, booking } = await fixture();
    await repos.events.updateStatus(event.id, 'cancelled');
    expect((await repos.bookings.findById(booking.id))?.status).toBe(
      'cancelled',
    );
    let attempts = 0;
    await expect(
      withTransactionRetry(async () => {
        attempts += 1;
        if (attempts === 1)
          throw Object.assign(new Error('serialization failure'), {
            code: '40001',
          });
        return 'committed';
      }),
    ).resolves.toBe('committed');
    expect(attempts).toBe(2);
  });
});

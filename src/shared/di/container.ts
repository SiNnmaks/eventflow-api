import type { FastifyBaseLogger } from 'fastify';
import {
  BookingsService,
  InMemoryBookingsRepository,
  PostgresBookingRepository,
  PostgresIdempotencyRepository,
  type BookingsRepository,
} from '../../modules/bookings/index.js';
import {
  EventsService,
  InMemoryEventsRepository,
  PostgresEventRepository,
  type EventsRepository,
} from '../../modules/events/index.js';
import {
  ServicesService,
  InMemoryServicesRepository,
  PostgresServiceRepository,
  type ServicesRepository,
} from '../../modules/services/index.js';
import {
  VenuesService,
  InMemoryVenueRepository,
  PostgresVenueRepository,
  type VenueRepository,
} from '../../modules/venues/index.js';
import {
  InMemoryIdempotencyRepository,
  type IdempotencyRepository,
} from './idempotency.repo.js';
import type { AppConfig } from '../config/env.js';
import { createPostgresClient } from '../db/postgres.js';
import type { Sql } from 'postgres';
import { createBookingEngine } from '@eventflow/booking-engine';
import { randomUUID } from 'node:crypto';
import { hashIdempotencyRequest } from './idempotency.repo.js';

export interface RepositorySet {
  venues: VenueRepository;
  services: ServicesRepository;
  events: EventsRepository;
  bookings: BookingsRepository;
  idempotency: IdempotencyRepository;
}

export interface AppServices {
  venues: VenuesService;
  services: ServicesService;
  events: EventsService;
  bookings: BookingsService;
}

export interface AppContainer {
  repositories: RepositorySet;
  services: AppServices;
  sql?: Sql;
}

export function createContainer(
  logger: FastifyBaseLogger,
  config: AppConfig,
  overrides: Partial<RepositorySet> = {},
): AppContainer {
  const sql =
    config.STORAGE_MODE === 'postgres'
      ? createPostgresClient(config.DATABASE_URL, logger)
      : undefined;
  const eventsRepository =
    overrides.events ??
    (sql
      ? new PostgresEventRepository(sql, logger)
      : new InMemoryEventsRepository(logger));
  const idempotencyRepository =
    overrides.idempotency ??
    (sql
      ? new PostgresIdempotencyRepository(sql, logger)
      : new InMemoryIdempotencyRepository(logger));
  const bookingsRepository =
    overrides.bookings ??
    (sql
      ? new PostgresBookingRepository(sql, logger)
      : new InMemoryBookingsRepository(
          logger,
          eventsRepository,
          idempotencyRepository,
        ));
  const repositories: RepositorySet = {
    venues:
      overrides.venues ??
      (sql
        ? new PostgresVenueRepository(sql, logger)
        : new InMemoryVenueRepository(logger)),
    services:
      overrides.services ??
      (sql
        ? new PostgresServiceRepository(sql, logger)
        : new InMemoryServicesRepository(logger)),
    events: eventsRepository,
    bookings: bookingsRepository,
    idempotency: idempotencyRepository,
  };
  const bookingEngine = createBookingEngine({
    bookings: repositories.bookings,
    events: repositories.events,
    venues: repositories.venues,
    services: repositories.services,
    idempotency: {
      find: (key, endpoint) => repositories.idempotency.find(key, endpoint),
      hashRequest: hashIdempotencyRequest,
    },
    transactions: { run: (work) => work() },
    clock: { now: () => new Date() },
    ids: { next: randomUUID },
    logger: { info: (message, fields) => logger.info(fields ?? {}, message) },
  });

  return {
    sql,
    repositories,
    services: {
      venues: new VenuesService(repositories.venues),
      services: new ServicesService(repositories.services),
      events: new EventsService(repositories.events, repositories.bookings),
      bookings: new BookingsService(
        {
          bookings: repositories.bookings,
          events: repositories.events,
          venues: repositories.venues,
          services: repositories.services,
          idempotency: repositories.idempotency,
        },
        bookingEngine,
      ),
    },
  };
}

declare module 'fastify' {
  interface FastifyInstance {
    container: AppContainer;
    services: AppServices;
  }
}

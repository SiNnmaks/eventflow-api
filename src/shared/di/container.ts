import type { FastifyBaseLogger } from 'fastify';
import {
  BookingsService,
  InMemoryBookingsRepository,
  type BookingsRepository,
} from '../../modules/bookings/index.js';
import {
  EventsService,
  InMemoryEventsRepository,
  type EventsRepository,
} from '../../modules/events/index.js';
import {
  ServicesService,
  InMemoryServicesRepository,
  type ServicesRepository,
} from '../../modules/services/index.js';
import {
  VenuesService,
  InMemoryVenueRepository,
  type VenueRepository,
} from '../../modules/venues/index.js';
import {
  InMemoryIdempotencyRepository,
  type IdempotencyRepository,
} from './idempotency.repo.js';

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
}

export function createContainer(
  logger: FastifyBaseLogger,
  overrides: Partial<RepositorySet> = {},
): AppContainer {
  const repositories: RepositorySet = {
    venues: overrides.venues ?? new InMemoryVenueRepository(logger),
    services: overrides.services ?? new InMemoryServicesRepository(logger),
    events: overrides.events ?? new InMemoryEventsRepository(logger),
    bookings: overrides.bookings ?? new InMemoryBookingsRepository(logger),
    idempotency:
      overrides.idempotency ?? new InMemoryIdempotencyRepository(logger),
  };

  return {
    repositories,
    services: {
      venues: new VenuesService(repositories.venues),
      services: new ServicesService(repositories.services),
      events: new EventsService(repositories.events, repositories.bookings),
      bookings: new BookingsService({
        bookings: repositories.bookings,
        events: repositories.events,
        venues: repositories.venues,
        services: repositories.services,
        idempotency: repositories.idempotency,
      }),
    },
  };
}

declare module 'fastify' {
  interface FastifyInstance {
    container: AppContainer;
    services: AppServices;
  }
}

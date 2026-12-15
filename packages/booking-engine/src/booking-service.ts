import type {
  BookingEngineDependencies,
  BookingEntity,
  CreateBookingInput,
  IdempotencyWrite,
} from './ports.js';

export class BookingDomainException extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'BookingDomainException';
  }
}

export interface CreateBookingResult {
  statusCode: number;
  body: BookingEntity;
}
export interface BookingEngine {
  create(
    input: CreateBookingInput,
    idempotencyKey?: string,
  ): Promise<CreateBookingResult>;
}

function price(
  rate: number,
  duration: number,
  services: { id: string; priceCents: number; priceType: 'fixed' | 'hourly' }[],
) {
  const unique = [
    ...new Map(services.map((service) => [service.id, service])).values(),
  ];
  const venueCost = Math.round(rate * duration);
  const servicesCost = unique.reduce(
    (sum, service) =>
      sum +
      (service.priceType === 'fixed'
        ? service.priceCents
        : Math.round(service.priceCents * duration)),
    0,
  );
  const discountPercent = unique.length >= 3 ? 10 : 0;
  const total = venueCost + servicesCost;
  return {
    unique,
    discountPercent,
    totalCents: discountPercent ? Math.round(total * 0.9) : total,
  };
}

export function createBookingEngine(
  deps: BookingEngineDependencies,
): BookingEngine {
  return {
    async create(input, key) {
      const operationId = deps.ids.next();
      const startedAt = deps.clock.now().getTime();
      const endpoint = 'POST /api/v1/bookings';
      if (key) {
        const previous = await deps.idempotency.find(key, endpoint);
        if (previous) {
          if (previous.requestHash !== deps.idempotency.hashRequest(input))
            throw new BookingDomainException(
              422,
              'IDEMPOTENCY_KEY_CONFLICT',
              'Idempotency-Key was already used with a different request payload',
            );
          return {
            statusCode: previous.statusCode,
            body: previous.responseBody as BookingEntity,
          };
        }
      }
      const [event, venue] = await Promise.all([
        deps.events.findById(input.eventId),
        deps.venues.findById(input.venueId),
      ]);
      if (!event)
        throw new BookingDomainException(
          404,
          'ENTITY_NOT_FOUND',
          `Event ${input.eventId} was not found`,
        );
      if (event.status === 'cancelled' || event.status === 'completed')
        throw new BookingDomainException(
          422,
          'INVALID_STATE_TRANSITION',
          `Cannot book an event in ${event.status} state`,
        );
      if (!venue)
        throw new BookingDomainException(
          404,
          'ENTITY_NOT_FOUND',
          `Venue ${input.venueId} was not found`,
        );
      if (!venue.isActive)
        throw new BookingDomainException(
          422,
          'VENUE_INACTIVE',
          'Venue is not active',
        );
      if (event.expectedGuests > venue.capacity)
        throw new BookingDomainException(
          422,
          'CAPACITY_EXCEEDED',
          'Expected guests exceed venue capacity',
        );
      const serviceIds = [...new Set(input.serviceIds)];
      const services = await deps.services.findByIds(serviceIds);
      if (services.length !== serviceIds.length) {
        const found = new Set(services.map((service) => service.id));
        throw new BookingDomainException(
          404,
          'ENTITY_NOT_FOUND',
          `Service ${serviceIds.find((id) => !found.has(id)) ?? ''} was not found`,
        );
      }
      const duration =
        (Date.parse(event.endTime) - Date.parse(event.startTime)) / 3_600_000;
      if (!Number.isFinite(duration) || duration <= 0)
        throw new BookingDomainException(
          422,
          'INVALID_TIME_RANGE',
          'Event endTime must be later than startTime',
        );
      const quote = price(venue.hourlyRateCents, duration, services);
      const body = await deps.transactions.run(() =>
        deps.bookings.create(
          {
            eventId: event.id,
            venueId: venue.id,
            status: 'pending',
            venueRateSnapshotCents: venue.hourlyRateCents,
            discountPercent: quote.discountPercent,
            totalCents: quote.totalCents,
            services: quote.unique.map((service) => ({
              serviceId: service.id,
              unitPriceSnapshotCents: service.priceCents,
              pricingTypeSnapshot: service.priceType,
            })),
          },
          key
            ? ({
                idempotencyKey: key,
                endpoint,
                requestBody: input,
                statusCode: 201,
              } satisfies IdempotencyWrite)
            : undefined,
        ),
      );
      deps.logger.info('Booking created', {
        operationId,
        elapsedMs: Math.max(0, deps.clock.now().getTime() - startedAt),
        bookingId: body.id,
        durationHours: duration,
        totalCents: body.totalCents,
      });
      return { statusCode: 201, body };
    },
  };
}

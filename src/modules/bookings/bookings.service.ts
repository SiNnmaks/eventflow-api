import { AppError } from '../../shared/errors/app-error.js';
import type { IdempotencyRepository } from '../../shared/di/idempotency.repo.js';
import { hashIdempotencyRequest } from '../../shared/di/idempotency.repo.js';
import type { EventsRepository } from '../events/index.js';
import type { ServicesRepository } from '../services/index.js';
import type { VenueRepository } from '../venues/index.js';
import type { BookingsRepository } from './index.js';
import type { Booking, CreateBookingInput } from './bookings.types.js';

export interface IdempotentResult<T> {
  statusCode: number;
  body: T;
}

export interface BookingDependencies {
  bookings: BookingsRepository;
  events: EventsRepository;
  venues: VenueRepository;
  services: ServicesRepository;
  idempotency: IdempotencyRepository;
}

export class BookingsService {
  constructor(private readonly dependencies: BookingDependencies) {}

  private async replay<T>(
    key: string | undefined,
    endpoint: string,
    requestBody: unknown,
  ): Promise<IdempotentResult<T> | null> {
    if (!key) return null;
    const record = await this.dependencies.idempotency.find(key, endpoint);
    if (!record) return null;
    if (record.requestHash !== hashIdempotencyRequest(requestBody)) {
      throw AppError.unprocessable(
        'Idempotency-Key was already used with a different request payload',
        'IDEMPOTENCY_KEY_CONFLICT',
      );
    }
    return { statusCode: record.statusCode, body: record.responseBody as T };
  }

  private async saveIdempotent<T>(
    key: string | undefined,
    endpoint: string,
    requestBody: unknown,
    result: IdempotentResult<T>,
  ): Promise<IdempotentResult<T>> {
    if (key) {
      await this.dependencies.idempotency.save(
        key,
        endpoint,
        requestBody,
        result.statusCode,
        result.body,
      );
    }
    return result;
  }

  async create(
    input: CreateBookingInput,
    idempotencyKey?: string,
  ): Promise<IdempotentResult<Booking>> {
    const endpoint = 'POST /api/v1/bookings';
    const requestBody = input;
    const previous = await this.replay<Booking>(
      idempotencyKey,
      endpoint,
      requestBody,
    );
    if (previous) return previous;

    const [event, venue] = await Promise.all([
      this.dependencies.events.findById(input.eventId),
      this.dependencies.venues.findById(input.venueId),
    ]);
    if (!event) throw AppError.notFound(`Event ${input.eventId} was not found`);
    if (event.status === 'cancelled' || event.status === 'completed') {
      throw AppError.unprocessable(
        `Cannot book an event in ${event.status} state`,
        'INVALID_STATE_TRANSITION',
      );
    }
    if (!venue) throw AppError.notFound(`Venue ${input.venueId} was not found`);
    if (!venue.isActive) {
      throw AppError.unprocessable('Venue is not active', 'VENUE_INACTIVE');
    }
    if (event.expectedGuests > venue.capacity) {
      throw AppError.unprocessable(
        'Expected guests exceed venue capacity',
        'CAPACITY_EXCEEDED',
      );
    }

    const uniqueServiceIds = [...new Set(input.serviceIds)];
    const services =
      await this.dependencies.services.findByIds(uniqueServiceIds);
    if (services.length !== uniqueServiceIds.length) {
      const foundIds = new Set(services.map((service) => service.id));
      const missingId = uniqueServiceIds.find((id) => !foundIds.has(id));
      throw AppError.notFound(`Service ${missingId ?? ''} was not found`);
    }

    const durationHours =
      (Date.parse(event.endTime) - Date.parse(event.startTime)) / 3_600_000;
    const venueCost = Math.round(venue.hourlyRateCents * durationHours);
    const serviceCost = services.reduce(
      (sum, service) =>
        sum +
        (service.priceType === 'fixed'
          ? service.priceCents
          : Math.round(service.priceCents * durationHours)),
      0,
    );
    const baseCents = venueCost + serviceCost;
    const discountPercent = services.length >= 3 ? 10 : 0;
    const totalCents = discountPercent
      ? Math.round(baseCents * 0.9)
      : baseCents;
    const booking = await this.dependencies.bookings.create({
      eventId: event.id,
      venueId: venue.id,
      status: 'pending',
      venueRateSnapshotCents: venue.hourlyRateCents,
      discountPercent,
      totalCents,
      services: services.map((service) => ({
        serviceId: service.id,
        unitPriceSnapshotCents: service.priceCents,
        pricingTypeSnapshot: service.priceType,
      })),
    });

    return this.saveIdempotent(idempotencyKey, endpoint, requestBody, {
      statusCode: 201,
      body: booking,
    });
  }

  async confirm(
    id: string,
    idempotencyKey?: string,
  ): Promise<IdempotentResult<Booking>> {
    const endpoint = `POST /api/v1/bookings/${id}/confirm`;
    const requestBody = {};
    const previous = await this.replay<Booking>(
      idempotencyKey,
      endpoint,
      requestBody,
    );
    if (previous) return previous;

    const booking = await this.dependencies.bookings.findById(id);
    if (!booking) throw AppError.notFound(`Booking ${id} was not found`);
    if (booking.status !== 'pending') {
      throw AppError.unprocessable(
        `Cannot confirm a ${booking.status} booking`,
        'INVALID_STATE_TRANSITION',
      );
    }

    const [event, venue, otherBookings] = await Promise.all([
      this.dependencies.events.findById(booking.eventId),
      this.dependencies.venues.findById(booking.venueId),
      this.dependencies.bookings.findByVenueId(booking.venueId),
    ]);
    if (!event)
      throw AppError.notFound(`Event ${booking.eventId} was not found`);
    if (!venue)
      throw AppError.notFound(`Venue ${booking.venueId} was not found`);
    if (!venue.isActive) {
      throw AppError.unprocessable('Venue is not active', 'VENUE_INACTIVE');
    }
    if (event.status !== 'draft' && event.status !== 'planned') {
      throw AppError.unprocessable(
        `Cannot confirm a booking for an event in ${event.status} state`,
        'INVALID_STATE_TRANSITION',
      );
    }

    for (const otherBooking of otherBookings) {
      if (otherBooking.id === booking.id || otherBooking.status !== 'confirmed')
        continue;
      const otherEvent = await this.dependencies.events.findById(
        otherBooking.eventId,
      );
      if (
        otherEvent &&
        Date.parse(otherEvent.startTime) < Date.parse(event.endTime) &&
        Date.parse(otherEvent.endTime) > Date.parse(event.startTime)
      ) {
        throw AppError.conflict(
          'Venue is already booked for the requested time range',
          'VENUE_SLOT_CONFLICT',
        );
      }
    }

    const confirmed = await this.dependencies.bookings.updateStatus(
      id,
      'confirmed',
    );
    if (!confirmed) throw AppError.notFound(`Booking ${id} was not found`);
    if (event.status === 'draft') {
      await this.dependencies.events.updateStatus(event.id, 'planned');
    }

    return this.saveIdempotent(idempotencyKey, endpoint, requestBody, {
      statusCode: 200,
      body: confirmed,
    });
  }

  async cancel(id: string): Promise<Booking> {
    const booking = await this.dependencies.bookings.findById(id);
    if (!booking) throw AppError.notFound(`Booking ${id} was not found`);
    if (booking.status === 'cancelled') return booking;
    const cancelled = await this.dependencies.bookings.updateStatus(
      id,
      'cancelled',
    );
    if (!cancelled) throw AppError.notFound(`Booking ${id} was not found`);
    return cancelled;
  }

  list() {
    return this.dependencies.bookings.list();
  }
}

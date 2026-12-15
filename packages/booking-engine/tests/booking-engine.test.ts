import { describe, expect, it } from 'vitest';
import { createBookingEngine } from '../src/index.js';
import type { BookingEngineDependencies } from '../src/ports.js';

function makeDependencies(): BookingEngineDependencies {
  const booking = {
    id: 'booking-1',
    eventId: 'event-1',
    venueId: 'venue-1',
    status: 'pending' as const,
    venueRateSnapshotCents: 1000,
    discountPercent: 10,
    totalCents: 2700,
    services: [],
    createdAt: '2030-01-01T00:00:00.000Z',
  };
  return {
    bookings: {
      create: async (input) => ({
        ...input,
        id: booking.id,
        createdAt: booking.createdAt,
      }),
    },
    events: {
      findById: async () => ({
        id: 'event-1',
        startTime: '2030-01-01T10:00:00Z',
        endTime: '2030-01-01T12:00:00Z',
        expectedGuests: 10,
        status: 'draft',
      }),
    },
    venues: {
      findById: async () => ({
        id: 'venue-1',
        capacity: 20,
        hourlyRateCents: 1000,
        isActive: true,
      }),
    },
    services: {
      findByIds: async (ids) =>
        ids.map((id) => ({ id, priceCents: 500, priceType: 'fixed' as const })),
    },
    idempotency: {
      find: async () => null,
      hashRequest: (value) => JSON.stringify(value),
    },
    transactions: { run: (work) => work() },
    clock: { now: () => new Date('2030-01-01T00:00:00Z') },
    ids: { next: () => 'booking-1' },
    logger: { info: () => undefined },
  };
}

describe('booking engine', () => {
  it('applies a ten percent discount for three unique services', async () => {
    const deps = makeDependencies();
    let createdTotal = 0;
    deps.bookings.create = async (input) => {
      createdTotal = input.totalCents;
      return {
        ...input,
        id: 'booking-1',
        createdAt: '2030-01-01T00:00:00.000Z',
      };
    };
    await createBookingEngine(deps).create({
      eventId: 'event-1',
      venueId: 'venue-1',
      serviceIds: ['a', 'b', 'c', 'c'],
    });
    expect(createdTotal).toBe(3150);
  });

  it('replays the stored response for a matching idempotency key', async () => {
    const deps = makeDependencies();
    const cached = {
      id: 'cached',
      eventId: 'event-1',
      venueId: 'venue-1',
      status: 'pending' as const,
      venueRateSnapshotCents: 0,
      discountPercent: 0,
      totalCents: 0,
      services: [],
      createdAt: '2030-01-01T00:00:00.000Z',
    };
    deps.idempotency.find = async () => ({
      requestHash: JSON.stringify({
        eventId: 'event-1',
        venueId: 'venue-1',
        serviceIds: [],
      }),
      statusCode: 201,
      responseBody: cached,
    });
    const result = await createBookingEngine(deps).create(
      { eventId: 'event-1', venueId: 'venue-1', serviceIds: [] },
      'idem-1',
    );
    expect(result.body.id).toBe('cached');
  });
});

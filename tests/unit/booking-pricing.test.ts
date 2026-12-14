import { describe, expect, it } from 'vitest';
import {
  calculateBookingPrice,
  calculateDurationHours,
  isVenueAvailable,
} from '../../src/modules/bookings/booking-pricing.js';

describe('booking pricing', () => {
  it('validates interval bounds and preserves fractional durations', () => {
    expect(
      calculateDurationHours('2030-01-01T10:00:00Z', '2030-01-01T11:30:00Z'),
    ).toBe(1.5);
    expect(() =>
      calculateDurationHours('2030-01-01T11:00:00Z', '2030-01-01T11:00:00Z'),
    ).toThrow('endTime must be later than startTime');
    expect(() =>
      calculateDurationHours('invalid', '2030-01-01T12:00:00Z'),
    ).toThrow('endTime must be later than startTime');
  });

  it.each([0, 1, 2, 3, 4])('prices %i unique services', (count) => {
    const services = Array.from({ length: count }, (_, index) => ({
      id: `service-${index}`,
      priceCents: 101,
      priceType: 'fixed' as const,
    }));
    const price = calculateBookingPrice({
      venueHourlyRateCents: 100,
      durationHours: 1.5,
      services,
    });
    const base = 150 + count * 101;
    expect(price.discountPercent).toBe(count >= 3 ? 10 : 0);
    expect(price.totalCents).toBe(count >= 3 ? Math.round(base * 0.9) : base);
    expect(price.venueCostCents).toBe(150);
  });

  it('prices fixed and hourly services and rounds each hourly amount', () => {
    const result = calculateBookingPrice({
      venueHourlyRateCents: 0,
      durationHours: 1.5,
      services: [
        { id: 'fixed', priceCents: 13, priceType: 'fixed' },
        { id: 'hourly', priceCents: 5, priceType: 'hourly' },
      ],
    });
    expect(result).toMatchObject({
      venueCostCents: 0,
      servicesCostCents: 21,
      totalCents: 21,
      discountPercent: 0,
    });
  });

  it('counts and prices each service ID once', () => {
    const service = {
      id: 'same',
      priceCents: 101,
      priceType: 'fixed' as const,
    };
    const result = calculateBookingPrice({
      venueHourlyRateCents: 10,
      durationHours: 1,
      services: [service, service, service],
    });
    expect(result.uniqueServices).toHaveLength(1);
    expect(result.discountPercent).toBe(0);
    expect(result.totalCents).toBe(111);
  });

  it.each([
    [100, 100, true, true],
    [101, 100, true, false],
    [100, 100, false, false],
  ])(
    'checks venue capacity and activity',
    (guests, capacity, active, valid) => {
      expect(isVenueAvailable(guests, capacity, active)).toBe(valid);
    },
  );
});

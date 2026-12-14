export interface PricedService {
  id: string;
  priceCents: number;
  priceType: 'fixed' | 'hourly';
}

export interface BookingPriceInput {
  venueHourlyRateCents: number;
  durationHours: number;
  services: PricedService[];
}

export interface BookingPrice {
  uniqueServices: PricedService[];
  venueCostCents: number;
  servicesCostCents: number;
  discountPercent: 0 | 10;
  totalCents: number;
}

export function calculateDurationHours(
  startTime: string | Date,
  endTime: string | Date,
): number {
  const durationHours =
    (Date.parse(String(endTime)) - Date.parse(String(startTime))) / 3_600_000;
  if (!Number.isFinite(durationHours) || durationHours <= 0) {
    throw new RangeError('endTime must be later than startTime');
  }
  return durationHours;
}

export function calculateBookingPrice(input: BookingPriceInput): BookingPrice {
  const uniqueServices = [
    ...new Map(input.services.map((service) => [service.id, service])).values(),
  ];
  const venueCostCents = Math.round(
    input.venueHourlyRateCents * input.durationHours,
  );
  const servicesCostCents = uniqueServices.reduce(
    (sum, service) =>
      sum +
      (service.priceType === 'fixed'
        ? service.priceCents
        : Math.round(service.priceCents * input.durationHours)),
    0,
  );
  const discountPercent = uniqueServices.length >= 3 ? 10 : 0;
  const baseCents = venueCostCents + servicesCostCents;
  return {
    uniqueServices,
    venueCostCents,
    servicesCostCents,
    discountPercent,
    totalCents:
      discountPercent === 10 ? Math.round(baseCents * 0.9) : baseCents,
  };
}

export function isVenueAvailable(
  expectedGuests: number,
  venueCapacity: number,
  venueIsActive: boolean,
): boolean {
  return expectedGuests <= venueCapacity && venueIsActive === true;
}

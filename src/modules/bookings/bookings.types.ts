import type { MoneyCents, UUID } from '../../shared/types/common.js';
import type { ServicePriceType } from '../services/index.js';

export type BookingStatus = 'pending' | 'confirmed' | 'cancelled';

export interface BookingServiceSnapshot {
  serviceId: UUID;
  unitPriceSnapshotCents: MoneyCents;
  pricingTypeSnapshot: ServicePriceType;
}

export interface Booking {
  id: UUID;
  eventId: UUID;
  venueId: UUID;
  status: BookingStatus;
  venueRateSnapshotCents: MoneyCents;
  discountPercent: number;
  totalCents: MoneyCents;
  services: BookingServiceSnapshot[];
  createdAt: string;
}

export interface CreateBookingInput {
  eventId: UUID;
  venueId: UUID;
  serviceIds: UUID[];
}

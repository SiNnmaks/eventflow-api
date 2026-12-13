import type { Booking } from './bookings.types.js';

export interface BookingsRepository {
  findById(id: Booking['id']): Promise<Booking | null>;
}

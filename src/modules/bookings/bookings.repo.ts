import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { logStorageOperation } from '../../shared/logger/storage-logger.js';
import type { Booking, BookingStatus } from './bookings.types.js';

export interface BookingsRepository {
  create(booking: Omit<Booking, 'id' | 'createdAt'>): Promise<Booking>;
  findById(id: Booking['id']): Promise<Booking | null>;
  findByEventId(eventId: string): Promise<Booking[]>;
  findByVenueId(venueId: string): Promise<Booking[]>;
  list(): Promise<Booking[]>;
  updateStatus(id: string, status: BookingStatus): Promise<Booking | null>;
}

export class InMemoryBookingsRepository implements BookingsRepository {
  private readonly records = new Map<string, Booking>();

  constructor(private readonly logger: FastifyBaseLogger) {}

  async create(input: Omit<Booking, 'id' | 'createdAt'>): Promise<Booking> {
    logStorageOperation(this.logger, 'bookings', 'create');
    const booking: Booking = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.records.set(booking.id, booking);
    return structuredClone(booking);
  }

  async findById(id: string): Promise<Booking | null> {
    logStorageOperation(this.logger, 'bookings', 'findById');
    const booking = this.records.get(id);
    return booking ? structuredClone(booking) : null;
  }

  async findByEventId(eventId: string): Promise<Booking[]> {
    logStorageOperation(this.logger, 'bookings', 'findByEventId');
    return [...this.records.values()]
      .filter((booking) => booking.eventId === eventId)
      .map((booking) => structuredClone(booking));
  }

  async findByVenueId(venueId: string): Promise<Booking[]> {
    logStorageOperation(this.logger, 'bookings', 'findByVenueId');
    return [...this.records.values()]
      .filter((booking) => booking.venueId === venueId)
      .map((booking) => structuredClone(booking));
  }

  async list(): Promise<Booking[]> {
    logStorageOperation(this.logger, 'bookings', 'list');
    return [...this.records.values()].map((booking) =>
      structuredClone(booking),
    );
  }

  async updateStatus(
    id: string,
    status: BookingStatus,
  ): Promise<Booking | null> {
    logStorageOperation(this.logger, 'bookings', 'updateStatus');
    const booking = this.records.get(id);
    if (!booking) return null;
    const updated = { ...booking, status };
    this.records.set(id, updated);
    return structuredClone(updated);
  }
}

import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { logStorageOperation } from '../../shared/logger/storage-logger.js';
import type { CreateVenueInput, Venue } from './venues.types.js';

export interface VenueRepository {
  create(input: CreateVenueInput): Promise<Venue>;
  findById(id: Venue['id']): Promise<Venue | null>;
  list(): Promise<Venue[]>;
}

export class InMemoryVenueRepository implements VenueRepository {
  private readonly records = new Map<string, Venue>();

  constructor(private readonly logger: FastifyBaseLogger) {}

  async create(input: CreateVenueInput): Promise<Venue> {
    logStorageOperation(this.logger, 'venues', 'create');
    const venue: Venue = {
      ...input,
      id: randomUUID(),
      isActive: input.isActive ?? true,
      createdAt: new Date().toISOString(),
    };
    this.records.set(venue.id, venue);
    return structuredClone(venue);
  }

  async findById(id: string): Promise<Venue | null> {
    logStorageOperation(this.logger, 'venues', 'findById');
    const venue = this.records.get(id);
    return venue ? structuredClone(venue) : null;
  }

  async list(): Promise<Venue[]> {
    logStorageOperation(this.logger, 'venues', 'list');
    return [...this.records.values()].map((venue) => structuredClone(venue));
  }
}

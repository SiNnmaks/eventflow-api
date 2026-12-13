import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { logStorageOperation } from '../../shared/logger/storage-logger.js';
import type { Sql } from 'postgres';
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

interface VenueRow {
  id: string;
  name: string;
  capacity: number;
  hourly_rate_cents: number;
  is_active: boolean;
  created_at: Date | string;
}

function mapVenue(row: VenueRow): Venue {
  return {
    id: row.id,
    name: row.name,
    capacity: row.capacity,
    hourlyRateCents: row.hourly_rate_cents,
    isActive: row.is_active,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export class PostgresVenueRepository implements VenueRepository {
  constructor(
    private readonly sql: Sql,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async create(input: CreateVenueInput): Promise<Venue> {
    logStorageOperation(this.logger, 'venues', 'create');
    const id = randomUUID();
    const [row] = await this.sql`
      INSERT INTO venues (id, name, capacity, hourly_rate_cents, is_active)
      VALUES (${id}, ${input.name}, ${input.capacity}, ${input.hourlyRateCents}, ${input.isActive ?? true})
      RETURNING id, name, capacity, hourly_rate_cents, is_active, created_at
    `;
    if (!row) throw new Error('Inserted venue was not returned');
    return mapVenue(row as unknown as VenueRow);
  }

  async findById(id: string): Promise<Venue | null> {
    logStorageOperation(this.logger, 'venues', 'findById');
    const [row] = await this.sql`
      SELECT id, name, capacity, hourly_rate_cents, is_active, created_at
      FROM venues WHERE id = ${id}
    `;
    return row ? mapVenue(row as unknown as VenueRow) : null;
  }

  async list(): Promise<Venue[]> {
    logStorageOperation(this.logger, 'venues', 'list');
    const rows = await this.sql`
      SELECT id, name, capacity, hourly_rate_cents, is_active, created_at
      FROM venues ORDER BY created_at, id
    `;
    return rows.map((row) => mapVenue(row as unknown as VenueRow));
  }
}

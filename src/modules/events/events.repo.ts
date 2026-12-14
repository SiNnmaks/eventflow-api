import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { logStorageOperation } from '../../shared/logger/storage-logger.js';
import type { Sql } from 'postgres';
import { withTransactionRetry } from '../../shared/db/postgres.js';
import type {
  CreateEventInput,
  EventEntity,
  EventStatus,
} from './events.types.js';

export interface EventsRepository {
  create(input: CreateEventInput, organizerId: string): Promise<EventEntity>;
  findById(id: EventEntity['id']): Promise<EventEntity | null>;
  list(): Promise<EventEntity[]>;
  updateStatus(id: string, status: EventStatus): Promise<EventEntity | null>;
}

export class InMemoryEventsRepository implements EventsRepository {
  private readonly records = new Map<string, EventEntity>();

  constructor(private readonly logger: FastifyBaseLogger) {}

  async create(
    input: CreateEventInput,
    organizerId: string,
  ): Promise<EventEntity> {
    logStorageOperation(this.logger, 'events', 'create');
    const event: EventEntity = {
      ...input,
      id: randomUUID(),
      organizerId,
      status: 'draft',
      createdAt: new Date().toISOString(),
    };
    this.records.set(event.id, event);
    return structuredClone(event);
  }

  async findById(id: string): Promise<EventEntity | null> {
    logStorageOperation(this.logger, 'events', 'findById');
    const event = this.records.get(id);
    return event ? structuredClone(event) : null;
  }

  async list(): Promise<EventEntity[]> {
    logStorageOperation(this.logger, 'events', 'list');
    return [...this.records.values()].map((event) => structuredClone(event));
  }

  async updateStatus(
    id: string,
    status: EventStatus,
  ): Promise<EventEntity | null> {
    logStorageOperation(this.logger, 'events', 'updateStatus');
    const event = this.records.get(id);
    if (!event) return null;
    const updated = { ...event, status };
    this.records.set(id, updated);
    return structuredClone(updated);
  }
}

interface EventRow {
  id: string;
  organizer_id: string;
  title: string;
  start_time: Date | string;
  end_time: Date | string;
  expected_guests: number;
  budget_cents: number;
  status: EventStatus;
  created_at: Date | string;
}

function mapEvent(row: EventRow): EventEntity {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    startTime: new Date(row.start_time).toISOString(),
    endTime: new Date(row.end_time).toISOString(),
    expectedGuests: row.expected_guests,
    budgetCents: row.budget_cents,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export class PostgresEventRepository implements EventsRepository {
  constructor(
    private readonly sql: Sql,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async create(
    input: CreateEventInput,
    organizerId: string,
  ): Promise<EventEntity> {
    logStorageOperation(this.logger, 'events', 'create');
    const id = randomUUID();
    const [row] = await this.sql`
      INSERT INTO events (
        id, organizer_id, title, start_time, end_time,
        expected_guests, budget_cents, status
      ) VALUES (
        ${id}, ${organizerId}, ${input.title}, ${input.startTime}, ${input.endTime},
        ${input.expectedGuests}, ${input.budgetCents}, 'draft'
      )
      RETURNING id, organizer_id, title, start_time, end_time,
        expected_guests, budget_cents, status, created_at
    `;
    if (!row) throw new Error('Inserted event was not returned');
    return mapEvent(row as unknown as EventRow);
  }

  async findById(id: string): Promise<EventEntity | null> {
    logStorageOperation(this.logger, 'events', 'findById');
    const [row] = await this.sql`
      SELECT id, organizer_id, title, start_time, end_time,
        expected_guests, budget_cents, status, created_at
      FROM events WHERE id = ${id}
    `;
    return row ? mapEvent(row as unknown as EventRow) : null;
  }

  async list(): Promise<EventEntity[]> {
    logStorageOperation(this.logger, 'events', 'list');
    const rows = await this.sql`
      SELECT id, organizer_id, title, start_time, end_time,
        expected_guests, budget_cents, status, created_at
      FROM events ORDER BY created_at, id
    `;
    return rows.map((row) => mapEvent(row as unknown as EventRow));
  }

  async updateStatus(
    id: string,
    status: EventStatus,
  ): Promise<EventEntity | null> {
    logStorageOperation(this.logger, 'events', 'updateStatus');
    return withTransactionRetry(() =>
      this.sql.begin(async (transaction) => {
        const [row] = await transaction`
          UPDATE events SET status = ${status} WHERE id = ${id}
          RETURNING id, organizer_id, title, start_time, end_time,
            expected_guests, budget_cents, status, created_at
        `;
        if (!row) return null;
        if (status === 'cancelled') {
          await transaction`
            UPDATE bookings SET status = 'cancelled'
            WHERE event_id = ${id} AND status IN ('pending', 'confirmed')
          `;
        }
        return mapEvent(row as unknown as EventRow);
      }),
    );
  }
}

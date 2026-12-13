import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { logStorageOperation } from '../../shared/logger/storage-logger.js';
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

import type { EventEntity } from './events.types.js';

export interface EventsRepository {
  findById(id: EventEntity['id']): Promise<EventEntity | null>;
}

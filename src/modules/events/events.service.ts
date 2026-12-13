import type { EventsRepository } from './events.repo.js';

export class EventsService {
  constructor(private readonly repository: EventsRepository) {}

  findById(id: string) {
    return this.repository.findById(id);
  }
}

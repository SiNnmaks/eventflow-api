import type { BookingsRepository } from './bookings.repo.js';

export class BookingsService {
  constructor(private readonly repository: BookingsRepository) {}

  findById(id: string) {
    return this.repository.findById(id);
  }
}

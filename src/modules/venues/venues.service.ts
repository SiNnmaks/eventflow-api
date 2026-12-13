import type { VenueRepository } from './venues.repo.js';

export class VenuesService {
  constructor(private readonly repository: VenueRepository) {}

  findById(id: string) {
    return this.repository.findById(id);
  }
}

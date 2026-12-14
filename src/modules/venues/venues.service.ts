import type { VenueRepository } from './venues.repo.js';
import type { CreateVenueInput } from './venues.types.js';

export class VenuesService {
  constructor(private readonly repository: VenueRepository) {}

  create(input: CreateVenueInput) {
    return this.repository.create(input);
  }

  list() {
    return this.repository.list();
  }
}

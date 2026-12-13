import type { Venue } from './venues.types.js';

export interface VenueRepository {
  findById(id: Venue['id']): Promise<Venue | null>;
}

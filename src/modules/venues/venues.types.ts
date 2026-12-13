import type { MoneyCents, UUID } from '../../shared/types/common.js';

export interface Venue {
  id: UUID;
  name: string;
  capacity: number;
  hourlyRateCents: MoneyCents;
  isActive: boolean;
  createdAt: string;
}

export type CreateVenueInput = Omit<Venue, 'id' | 'createdAt' | 'isActive'> & {
  isActive?: boolean;
};

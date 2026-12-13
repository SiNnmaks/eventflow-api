import type { MoneyCents, UUID } from '../../shared/types/common.js';

export interface Venue {
  id: UUID;
  name: string;
  capacity: number;
  hourlyRateCents: MoneyCents;
  isActive: boolean;
}

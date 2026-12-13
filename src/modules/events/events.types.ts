import type { MoneyCents, UUID } from '../../shared/types/common.js';

export type EventStatus =
  'draft' | 'planned' | 'active' | 'completed' | 'cancelled';

export interface EventEntity {
  id: UUID;
  organizerId: UUID;
  title: string;
  startTime: string;
  endTime: string;
  expectedGuests: number;
  budgetCents: MoneyCents;
  status: EventStatus;
}

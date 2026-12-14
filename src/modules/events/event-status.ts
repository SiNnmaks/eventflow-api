import type { EventStatus } from './events.types.js';

const transitions: Record<EventStatus, readonly EventStatus[]> = {
  draft: ['planned', 'cancelled'],
  planned: ['active', 'cancelled'],
  active: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export function canTransitionEventStatus(
  current: EventStatus,
  next: EventStatus,
): boolean {
  return transitions[current].includes(next);
}

export type EventDateValidation =
  | { valid: true }
  | { valid: false; reason: 'invalid-range' | 'start-not-future' };

export function validateEventDates(
  startTime: string | Date,
  endTime: string | Date,
  now: Date,
): EventDateValidation {
  const start = Date.parse(String(startTime));
  const end = Date.parse(String(endTime));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return { valid: false, reason: 'invalid-range' };
  }
  if (!Number.isFinite(now.getTime()) || start <= now.getTime()) {
    return { valid: false, reason: 'start-not-future' };
  }
  return { valid: true };
}

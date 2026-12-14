import type { EventStatus } from './events.types.js';

export function canTransitionEventStatus(
  current: EventStatus,
  next: EventStatus,
): boolean {
  switch (current) {
    case 'draft':
      return next === 'planned' || next === 'cancelled';
    case 'planned':
      return next === 'active' || next === 'cancelled';
    case 'active':
      return next === 'completed' || next === 'cancelled';
    case 'completed':
    case 'cancelled':
      return false;
  }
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

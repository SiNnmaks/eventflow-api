import { describe, expect, it } from 'vitest';
import {
  canTransitionEventStatus,
  validateEventDates,
} from '../../src/modules/events/event-status.js';
import type { EventStatus } from '../../src/modules/events/events.types.js';

const statuses: EventStatus[] = [
  'draft',
  'planned',
  'active',
  'completed',
  'cancelled',
];
const allowed: Record<EventStatus, EventStatus[]> = {
  draft: ['planned', 'cancelled'],
  planned: ['active', 'cancelled'],
  active: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

describe('event status transitions', () => {
  it('accepts exactly the defined transitions', () => {
    for (const current of statuses) {
      for (const next of statuses) {
        expect(canTransitionEventStatus(current, next)).toBe(
          allowed[current].includes(next),
        );
      }
    }
  });
});

describe('event date validation', () => {
  const now = new Date('2030-01-01T10:00:00.000Z');

  it('accepts a future interval', () => {
    expect(
      validateEventDates(
        '2030-01-01T10:00:01.000Z',
        '2030-01-01T11:00:00.000Z',
        now,
      ),
    ).toEqual({ valid: true });
  });

  it.each([
    [
      '2030-01-01T10:00:00.000Z',
      '2030-01-01T11:00:00.000Z',
      'start-not-future',
    ],
    ['2030-01-01T11:00:00.000Z', '2030-01-01T11:00:00.000Z', 'invalid-range'],
    ['invalid', '2030-01-01T11:00:00.000Z', 'invalid-range'],
  ] as const)('rejects invalid dates (%s)', (start, end, reason) => {
    expect(validateEventDates(start, end, now)).toEqual({
      valid: false,
      reason,
    });
  });
});

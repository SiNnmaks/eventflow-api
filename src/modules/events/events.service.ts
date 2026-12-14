import { requestContext } from '../../shared/context/request-context.js';
import { AppError } from '../../shared/errors/app-error.js';
import type { BookingsRepository } from '../bookings/index.js';
import type { EventsRepository } from './events.repo.js';
import type { CreateEventInput, EventStatus } from './events.types.js';
import {
  canTransitionEventStatus,
  validateEventDates,
} from './event-status.js';

export class EventsService {
  constructor(
    private readonly repository: EventsRepository,
    private readonly bookingsRepository: BookingsRepository,
  ) {}

  create(input: CreateEventInput) {
    const organizerId = requestContext.getStore()?.userId;
    if (!organizerId) {
      throw AppError.badRequest(
        'A valid x-user-id header is required',
        'MISSING_USER_ID',
      );
    }
    const dates = validateEventDates(
      input.startTime,
      input.endTime,
      new Date(),
    );
    if (!dates.valid && dates.reason === 'invalid-range') {
      throw AppError.unprocessable(
        'Event endTime must be later than startTime',
        'INVALID_TIME_RANGE',
      );
    }
    if (!dates.valid) {
      throw AppError.unprocessable(
        'Event startTime must be in the future',
        'INVALID_TIME_RANGE',
      );
    }
    return this.repository.create(input, organizerId);
  }

  list() {
    return this.repository.list();
  }

  async updateStatus(id: string, nextStatus: EventStatus) {
    const event = await this.repository.findById(id);
    if (!event) throw AppError.notFound(`Event ${id} was not found`);
    if (!canTransitionEventStatus(event.status, nextStatus)) {
      throw AppError.unprocessable(
        `Cannot change event status from ${event.status} to ${nextStatus}`,
        'INVALID_STATE_TRANSITION',
      );
    }

    const updated = await this.repository.updateStatus(id, nextStatus);
    if (!updated) throw AppError.notFound(`Event ${id} was not found`);

    if (nextStatus === 'cancelled') {
      const bookings = await this.bookingsRepository.findByEventId(id);
      await Promise.all(
        bookings
          .filter(
            (booking) =>
              booking.status === 'pending' || booking.status === 'confirmed',
          )
          .map((booking) =>
            this.bookingsRepository.updateStatus(booking.id, 'cancelled'),
          ),
      );
    }

    return updated;
  }
}

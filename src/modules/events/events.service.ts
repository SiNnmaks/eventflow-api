import { requestContext } from '../../shared/context/request-context.js';
import { AppError } from '../../shared/errors/app-error.js';
import type { BookingsRepository } from '../bookings/index.js';
import type { EventsRepository } from './events.repo.js';
import type { CreateEventInput, EventStatus } from './events.types.js';

const allowedTransitions: Record<EventStatus, EventStatus[]> = {
  draft: ['planned', 'cancelled'],
  planned: ['active', 'cancelled'],
  active: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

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
    if (Date.parse(input.endTime) <= Date.parse(input.startTime)) {
      throw AppError.unprocessable(
        'Event endTime must be later than startTime',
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
    if (!allowedTransitions[event.status].includes(nextStatus)) {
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

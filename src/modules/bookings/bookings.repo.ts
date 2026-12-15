import { randomUUID } from 'node:crypto';
import type { Sql, TransactionSql } from 'postgres';
import type { FastifyBaseLogger } from 'fastify';
import { AppError } from '../../shared/errors/app-error.js';
import { withTransactionRetry } from '../../shared/db/postgres.js';
import { hashIdempotencyRequest } from '../../shared/di/idempotency.repo.js';
import { logStorageOperation } from '../../shared/logger/storage-logger.js';
import type {
  IdempotencyRepository,
  IdempotencyWrite,
} from '../../shared/di/idempotency.repo.js';
import type { EventsRepository } from '../events/index.js';
import type { Booking, BookingStatus } from './bookings.types.js';

export interface BookingsRepository {
  create(
    booking: Omit<Booking, 'id' | 'createdAt'>,
    idempotency?: IdempotencyWrite,
  ): Promise<Booking>;
  confirm(id: string, idempotency?: IdempotencyWrite): Promise<Booking | null>;
  findById(id: Booking['id']): Promise<Booking | null>;
  findByEventId(eventId: string): Promise<Booking[]>;
  findByVenueId(venueId: string): Promise<Booking[]>;
  list(filter?: { status?: BookingStatus; limit?: number }): Promise<Booking[]>;
  updateStatus(id: string, status: BookingStatus): Promise<Booking | null>;
}

export class InMemoryBookingsRepository implements BookingsRepository {
  private readonly records = new Map<string, Booking>();

  constructor(
    private readonly logger: FastifyBaseLogger,
    private readonly eventsRepository?: EventsRepository,
    private readonly idempotencyRepository?: IdempotencyRepository,
  ) {}

  async create(
    input: Omit<Booking, 'id' | 'createdAt'>,
    idempotency?: IdempotencyWrite,
  ): Promise<Booking> {
    logStorageOperation(this.logger, 'bookings', 'create');
    const booking: Booking = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.records.set(booking.id, booking);
    if (idempotency) {
      await this.idempotencyRepository?.save(
        idempotency.idempotencyKey,
        idempotency.endpoint,
        idempotency.requestBody,
        idempotency.statusCode,
        booking,
      );
    }
    return structuredClone(booking);
  }

  async confirm(
    id: string,
    idempotency?: IdempotencyWrite,
  ): Promise<Booking | null> {
    logStorageOperation(this.logger, 'bookings', 'confirm');
    const confirmed = await this.updateStatus(id, 'confirmed');
    if (!confirmed) return null;

    const event = await this.eventsRepository?.findById(confirmed.eventId);
    if (event?.status === 'draft') {
      await this.eventsRepository?.updateStatus(event.id, 'planned');
    }
    if (idempotency) {
      await this.idempotencyRepository?.save(
        idempotency.idempotencyKey,
        idempotency.endpoint,
        idempotency.requestBody,
        idempotency.statusCode,
        confirmed,
      );
    }
    return confirmed;
  }

  async findById(id: string): Promise<Booking | null> {
    logStorageOperation(this.logger, 'bookings', 'findById');
    const booking = this.records.get(id);
    return booking ? structuredClone(booking) : null;
  }

  async findByEventId(eventId: string): Promise<Booking[]> {
    logStorageOperation(this.logger, 'bookings', 'findByEventId');
    return [...this.records.values()]
      .filter((booking) => booking.eventId === eventId)
      .map((booking) => structuredClone(booking));
  }

  async findByVenueId(venueId: string): Promise<Booking[]> {
    logStorageOperation(this.logger, 'bookings', 'findByVenueId');
    return [...this.records.values()]
      .filter((booking) => booking.venueId === venueId)
      .map((booking) => structuredClone(booking));
  }

  async list(
    filter: { status?: BookingStatus; limit?: number } = {},
  ): Promise<Booking[]> {
    logStorageOperation(this.logger, 'bookings', 'list');
    return [...this.records.values()]
      .filter((booking) => !filter.status || booking.status === filter.status)
      .slice(0, filter.limit ?? 100)
      .map((booking) => structuredClone(booking));
  }

  async updateStatus(
    id: string,
    status: BookingStatus,
  ): Promise<Booking | null> {
    logStorageOperation(this.logger, 'bookings', 'updateStatus');
    const booking = this.records.get(id);
    if (!booking) return null;
    const updated = { ...booking, status };
    this.records.set(id, updated);
    return structuredClone(updated);
  }
}

interface BookingRow {
  id: string;
  event_id: string;
  venue_id: string;
  status: BookingStatus;
  venue_rate_snapshot_cents: number;
  discount_percent: number;
  total_cents: number;
  created_at: Date | string;
}

interface BookingServiceRow {
  booking_id: string;
  service_id: string;
  unit_price_snapshot_cents: number;
  pricing_type_snapshot: 'fixed' | 'hourly';
}

interface ExistingIdempotencyRow {
  request_hash: string;
  status_code: number;
  response_body: unknown;
}

type QueryExecutor = Sql | TransactionSql;

function mapBooking(
  row: BookingRow,
  serviceRows: BookingServiceRow[] = [],
): Booking {
  return {
    id: row.id,
    eventId: row.event_id,
    venueId: row.venue_id,
    status: row.status,
    venueRateSnapshotCents: row.venue_rate_snapshot_cents,
    discountPercent: row.discount_percent,
    totalCents: row.total_cents,
    services: serviceRows.map((service) => ({
      serviceId: service.service_id,
      unitPriceSnapshotCents: service.unit_price_snapshot_cents,
      pricingTypeSnapshot: service.pricing_type_snapshot,
    })),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function idempotencyResponseBody(row: ExistingIdempotencyRow): Booking {
  return (
    typeof row.response_body === 'string'
      ? JSON.parse(row.response_body)
      : row.response_body
  ) as Booking;
}

async function findIdempotencyRecord(
  sql: QueryExecutor,
  idempotency: IdempotencyWrite | undefined,
): Promise<ExistingIdempotencyRow | null> {
  if (!idempotency) return null;
  const [row] = await sql<ExistingIdempotencyRow[]>`
    SELECT request_hash, status_code, response_body
    FROM idempotency_keys
    WHERE idempotency_key = ${idempotency.idempotencyKey}
      AND endpoint = ${idempotency.endpoint}
    FOR UPDATE
  `;
  if (!row) return null;
  if (row.request_hash !== hashIdempotencyRequest(idempotency.requestBody)) {
    throw AppError.unprocessable(
      'Idempotency-Key was already used with a different request payload',
      'IDEMPOTENCY_KEY_CONFLICT',
    );
  }
  return row;
}

async function saveIdempotencyRecord(
  transaction: QueryExecutor,
  idempotency: IdempotencyWrite | undefined,
  responseBody: Booking,
): Promise<Booking | null> {
  if (!idempotency) return null;
  const responseJson = JSON.stringify(responseBody);
  if (responseJson === undefined) {
    throw new TypeError('Idempotency response must be JSON serializable');
  }
  const inserted = await transaction<{ idempotency_key: string }[]>`
    INSERT INTO idempotency_keys (
      idempotency_key, endpoint, request_hash, status_code, response_body
    ) VALUES (
      ${idempotency.idempotencyKey}, ${idempotency.endpoint},
      ${hashIdempotencyRequest(idempotency.requestBody)},
      ${idempotency.statusCode}, ${responseJson}::jsonb
    )
    ON CONFLICT (idempotency_key, endpoint) DO NOTHING
    RETURNING idempotency_key
  `;
  if (inserted.length > 0) return null;

  const existing = await findIdempotencyRecord(transaction, idempotency);
  if (!existing)
    throw new Error('Conflicting idempotency record was not found');
  return idempotencyResponseBody(existing);
}

export class PostgresBookingRepository implements BookingsRepository {
  constructor(
    private readonly sql: Sql,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async create(
    input: Omit<Booking, 'id' | 'createdAt'>,
    idempotency?: IdempotencyWrite,
  ): Promise<Booking> {
    logStorageOperation(this.logger, 'bookings', 'create');
    return withTransactionRetry(() =>
      this.sql.begin(async (transaction) => {
        const existing = await findIdempotencyRecord(transaction, idempotency);
        if (existing) return idempotencyResponseBody(existing);

        const id = randomUUID();
        const createdAt = new Date();
        const candidate: Booking = {
          ...input,
          id,
          createdAt: createdAt.toISOString(),
        };
        const replay = await saveIdempotencyRecord(
          transaction,
          idempotency,
          candidate,
        );
        if (replay) return replay;
        const [row] = await transaction<BookingRow[]>`
          INSERT INTO bookings (
            id, event_id, venue_id, status, venue_rate_snapshot_cents,
            discount_percent, total_cents, created_at
          ) VALUES (
            ${id}, ${input.eventId}, ${input.venueId}, ${input.status},
            ${input.venueRateSnapshotCents}, ${input.discountPercent}, ${input.totalCents},
            ${createdAt}
          )
          RETURNING id, event_id, venue_id, status,
            venue_rate_snapshot_cents, discount_percent, total_cents, created_at
        `;
        if (!row) throw new Error('Inserted booking was not returned');

        if (input.services.length > 0) {
          await transaction`INSERT INTO booking_services ${transaction(
            input.services.map((service) => ({
              booking_id: id,
              service_id: service.serviceId,
              unit_price_snapshot_cents: service.unitPriceSnapshotCents,
              pricing_type_snapshot: service.pricingTypeSnapshot,
            })),
          )} `;
        }

        const booking = mapBooking(
          row,
          input.services.map((service) => ({
            booking_id: id,
            service_id: service.serviceId,
            unit_price_snapshot_cents: service.unitPriceSnapshotCents,
            pricing_type_snapshot: service.pricingTypeSnapshot,
          })),
        );
        return booking;
      }),
    );
  }

  async confirm(
    id: string,
    idempotency?: IdempotencyWrite,
  ): Promise<Booking | null> {
    logStorageOperation(this.logger, 'bookings', 'confirm');
    return withTransactionRetry(() =>
      this.sql.begin(async (transaction) => {
        const existing = await findIdempotencyRecord(transaction, idempotency);
        if (existing) return idempotencyResponseBody(existing);

        const [bookingRow] = await transaction<BookingRow[]>`
          SELECT id, event_id, venue_id, status, venue_rate_snapshot_cents,
            discount_percent, total_cents, created_at
          FROM bookings WHERE id = ${id} FOR UPDATE
        `;
        if (!bookingRow) return null;
        if (bookingRow.status !== 'pending') {
          throw AppError.unprocessable(
            `Cannot confirm a ${bookingRow.status} booking`,
            'INVALID_STATE_TRANSITION',
          );
        }

        const [venue] = await transaction`
          SELECT id, capacity, is_active FROM venues
          WHERE id = ${bookingRow.venue_id} FOR UPDATE
        `;
        if (!venue)
          throw AppError.notFound(`Venue ${bookingRow.venue_id} was not found`);
        if (!venue.is_active) {
          throw AppError.unprocessable('Venue is not active', 'VENUE_INACTIVE');
        }

        const [event] = await transaction`
          SELECT id, start_time, end_time, expected_guests, status
          FROM events WHERE id = ${bookingRow.event_id} FOR SHARE
        `;
        if (!event)
          throw AppError.notFound(`Event ${bookingRow.event_id} was not found`);
        if (event.status !== 'draft' && event.status !== 'planned') {
          throw AppError.unprocessable(
            `Cannot confirm a booking for an event in ${event.status} state`,
            'INVALID_STATE_TRANSITION',
          );
        }
        if (event.expected_guests > venue.capacity) {
          throw AppError.unprocessable(
            'Expected guests exceed venue capacity',
            'CAPACITY_EXCEEDED',
          );
        }

        const [overlap] = await transaction`
          SELECT b.id
          FROM bookings b
          JOIN events e ON e.id = b.event_id
          WHERE b.venue_id = ${bookingRow.venue_id}
            AND b.status = 'confirmed'
            AND b.id <> ${id}
            AND e.start_time < ${event.end_time}
            AND e.end_time > ${event.start_time}
          LIMIT 1
        `;
        if (overlap) {
          throw AppError.conflict(
            'Venue is already booked for the requested time range',
            'VENUE_SLOT_CONFLICT',
          );
        }

        const serviceRows = await transaction<BookingServiceRow[]>`
          SELECT booking_id, service_id, unit_price_snapshot_cents,
            pricing_type_snapshot
          FROM booking_services WHERE booking_id = ${id}
        `;
        const booking = mapBooking(
          { ...bookingRow, status: 'confirmed' },
          serviceRows,
        );
        const replay = await saveIdempotencyRecord(
          transaction,
          idempotency,
          booking,
        );
        if (replay) return replay;

        const [confirmedRow] = await transaction<BookingRow[]>`
          UPDATE bookings SET status = 'confirmed' WHERE id = ${id}
          RETURNING id, event_id, venue_id, status, venue_rate_snapshot_cents,
            discount_percent, total_cents, created_at
        `;
        if (!confirmedRow) return null;
        if (event.status === 'draft') {
          await transaction`UPDATE events SET status = 'planned' WHERE id = ${event.id}`;
        }
        return booking;
      }),
    );
  }

  async findById(id: string): Promise<Booking | null> {
    logStorageOperation(this.logger, 'bookings', 'findById');
    const [row] = await this.sql<BookingRow[]>`
      SELECT id, event_id, venue_id, status, venue_rate_snapshot_cents,
        discount_percent, total_cents, created_at
      FROM bookings WHERE id = ${id}
    `;
    if (!row) return null;
    const services = await this.sql<BookingServiceRow[]>`
      SELECT booking_id, service_id, unit_price_snapshot_cents,
        pricing_type_snapshot FROM booking_services WHERE booking_id = ${id}
    `;
    return mapBooking(row, services);
  }

  async findByEventId(eventId: string): Promise<Booking[]> {
    logStorageOperation(this.logger, 'bookings', 'findByEventId');
    const rows = await this.sql<BookingRow[]>`
      SELECT id, event_id, venue_id, status, venue_rate_snapshot_cents,
        discount_percent, total_cents, created_at
      FROM bookings WHERE event_id = ${eventId}
    `;
    return rows.map((row) => mapBooking(row));
  }

  async findByVenueId(venueId: string): Promise<Booking[]> {
    logStorageOperation(this.logger, 'bookings', 'findByVenueId');
    const rows = await this.sql<BookingRow[]>`
      SELECT id, event_id, venue_id, status, venue_rate_snapshot_cents,
        discount_percent, total_cents, created_at
      FROM bookings WHERE venue_id = ${venueId}
    `;
    return rows.map((row) => mapBooking(row));
  }

  async list(
    filter: { status?: BookingStatus; limit?: number } = {},
  ): Promise<Booking[]> {
    logStorageOperation(this.logger, 'bookings', 'list');
    const rows = await this.sql<BookingRow[]>`
      SELECT id, event_id, venue_id, status, venue_rate_snapshot_cents,
        discount_percent, total_cents, created_at
      FROM bookings
      ${filter.status ? this.sql`WHERE status = ${filter.status}` : this.sql``}
      ORDER BY created_at, id LIMIT ${Math.min(Math.max(filter.limit ?? 100, 1), 1000)}
    `;
    if (rows.length === 0) return [];

    const bookingIds = rows.map((row) => row.id);
    const serviceRows = await this.sql<BookingServiceRow[]>`
      SELECT booking_id, service_id, unit_price_snapshot_cents,
        pricing_type_snapshot
      FROM booking_services
      WHERE booking_id = ANY(${bookingIds}::uuid[])
    `;
    const servicesByBooking = new Map<string, BookingServiceRow[]>();
    for (const service of serviceRows) {
      const bookingServices = servicesByBooking.get(service.booking_id) ?? [];
      bookingServices.push(service);
      servicesByBooking.set(service.booking_id, bookingServices);
    }
    return rows.map((row) => mapBooking(row, servicesByBooking.get(row.id)));
  }

  async updateStatus(
    id: string,
    status: BookingStatus,
  ): Promise<Booking | null> {
    logStorageOperation(this.logger, 'bookings', 'updateStatus');
    const result = await this.sql`
      UPDATE bookings SET status = ${status} WHERE id = ${id}
      RETURNING id
    `;
    if (!result[0]) return null;
    return this.findById(id);
  }

  findAll(): Promise<Booking[]> {
    return this.list();
  }
}

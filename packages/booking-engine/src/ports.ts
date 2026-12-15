export type BookingStatus = 'pending' | 'confirmed' | 'cancelled';
export type ServicePriceType = 'fixed' | 'hourly';
export interface CreateBookingInput {
  eventId: string;
  venueId: string;
  serviceIds: string[];
}
export interface BookingServiceSnapshot {
  serviceId: string;
  unitPriceSnapshotCents: number;
  pricingTypeSnapshot: ServicePriceType;
}
export interface BookingEntity {
  id: string;
  eventId: string;
  venueId: string;
  status: BookingStatus;
  venueRateSnapshotCents: number;
  discountPercent: number;
  totalCents: number;
  services: BookingServiceSnapshot[];
  createdAt: string;
}
export interface EventEntity {
  id: string;
  startTime: string;
  endTime: string;
  expectedGuests: number;
  status: string;
}
export interface VenueEntity {
  id: string;
  capacity: number;
  hourlyRateCents: number;
  isActive: boolean;
}
export interface ServiceEntity {
  id: string;
  priceCents: number;
  priceType: ServicePriceType;
}
export interface IdempotencyRecord {
  requestHash: string;
  statusCode: number;
  responseBody: unknown;
}
export interface IdempotencyWrite {
  idempotencyKey: string;
  endpoint: string;
  requestBody: unknown;
  statusCode: number;
}
export interface BookingRepositoryPort {
  create(
    input: Omit<BookingEntity, 'id' | 'createdAt'>,
    idempotency?: IdempotencyWrite,
  ): Promise<BookingEntity>;
}
export interface TransactionRunnerPort {
  run<T>(work: () => Promise<T>): Promise<T>;
}
export interface IdempotencyStorePort {
  find(key: string, endpoint: string): Promise<IdempotencyRecord | null>;
  hashRequest(value: unknown): string;
}
export interface ClockPort {
  now(): Date;
}
export interface IdGeneratorPort {
  next(): string;
}
export interface LoggerPort {
  info(message: string, fields?: Record<string, unknown>): void;
}
export interface EventRepositoryPort {
  findById(id: string): Promise<EventEntity | null>;
}
export interface VenueRepositoryPort {
  findById(id: string): Promise<VenueEntity | null>;
}
export interface ServiceCatalogPort {
  findByIds(ids: string[]): Promise<ServiceEntity[]>;
}
export interface BookingEngineDependencies {
  bookings: BookingRepositoryPort;
  events: EventRepositoryPort;
  venues: VenueRepositoryPort;
  services: ServiceCatalogPort;
  idempotency: IdempotencyStorePort;
  transactions: TransactionRunnerPort;
  clock: ClockPort;
  ids: IdGeneratorPort;
  logger: LoggerPort;
}
export interface BookingDomainError {
  code: string;
  message: string;
  statusCode: number;
}

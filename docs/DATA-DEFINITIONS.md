```markdown
# Опис даних та контрактів інтерфейсів (Data Definitions)

## 1. Базові типи та правила подання
- **Ідентифікатори:** `UUID` (рядок формату UUIDv4/v7).
- **Грошові значення:** `MoneyCents` (`integer` — сума в копійках/центах для уникнення похибок чисел із рухомою комою).
- **Час:** ISO 8601 UTC рядки (`2026-12-20T10:00:00.000Z`).
- **Контекст ініціатора (v1):** передається в HTTP-заголовку `x-user-id: <uuid>`.

## 2. Доменні сутності (TypeScript Contracts)
```typescript
export type EventStatus = 'draft' | 'planned' | 'active' | 'completed' | 'cancelled';
export type ServicePriceType = 'fixed' | 'hourly';
export type BookingStatus = 'pending' | 'confirmed' | 'cancelled';

export interface Venue {
  id: string;
  name: string;
  capacity: number;
  hourlyRateCents: number;
  isActive: boolean;
}

export interface ServiceItem {
  id: string;
  name: string;
  category: string;
  priceType: ServicePriceType;
  priceCents: number;
}

export interface EventEntity {
  id: string;
  organizerId: string;
  title: string;
  startTime: string;
  endTime: string;
  expectedGuests: number;
  budgetCents: number;
  status: EventStatus;
}

export interface BookingServiceSnapshot {
  serviceId: string;
  unitPriceSnapshotCents: number;
  pricingTypeSnapshot: ServicePriceType;
}

export interface Booking {
  id: string;
  eventId: string;
  venueId: string;
  status: BookingStatus;
  venueRateSnapshotCents: number;
  discountPercent: number;
  totalCents: number;
  services: BookingServiceSnapshot[];
}
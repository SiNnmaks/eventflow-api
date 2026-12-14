# Словник даних і контракти EventFlow API (`docs/DATA-DEFINITIONS.md`)

## 1. Доменні сутності та типи полів

Усі грошові значення зберігаються та передаються виключно у вигляді цілих чисел (`integer`) у мінімальних грошових одиницях (центах / копійках), щоб уникнути похибок арифметики з рухомою комою. Часові мітки передаються у форматі ISO 8601 UTC (`timestamptz`).

### 1.1. `Venue` (Локація)
| Поле (API `camelCase`) | Поле (БД `snake_case`) | Тип | Обмеження та опис |
| :--- | :--- | :--- | :--- |
| `id` | `id` | `UUID` | Первинний ключ |
| `name` | `name` | `string` | Назва локації (непорожній рядок) |
| `capacity` | `capacity` | `integer` | Максимальна місткість гостей (`> 0`) |
| `hourlyRateCents` | `hourly_rate_cents` | `integer` | Погодинна ставка оренди в центах (`>= 0`) |
| `isActive` | `is_active` | `boolean` | Доступність локації для нових бронювань (за замовчуванням `true`) |
| `createdAt` | `created_at` | `string (ISO 8601)` | Час створення запису |

### 1.2. `Service` (Послуга підрядника)
| Поле (API `camelCase`) | Поле (БД `snake_case`) | Тип | Обмеження та опис |
| :--- | :--- | :--- | :--- |
| `id` | `id` | `UUID` | Первинний ключ |
| `name` | `name` | `string` | Назва послуги (кейтеринг, звук, фото тощо) |
| `category` | `category` | `string` | Категорія послуги |
| `priceType` | `price_type` | `'fixed' \| 'hourly'` | Модель тарифікації: фіксована за подію або погодинна |
| `priceCents` | `price_cents` | `integer` | Базова вартість у центах (`>= 0`) |
| `createdAt` | `created_at` | `string (ISO 8601)` | Час створення запису |

### 1.3. `Event` (Подія)
| Поле (API `camelCase`) | Поле (БД `snake_case`) | Тип | Обмеження та опис |
| :--- | :--- | :--- | :--- |
| `id` | `id` | `UUID` | Первинний ключ |
| `organizerId` | `organizer_id` | `UUID` | Ідентифікатор ініціатора (із заголовка `x-user-id`) |
| `title` | `title` | `string` | Назва події |
| `startTime` | `start_time` | `string (ISO 8601)` | Початок події (`startTime < endTime`) |
| `endTime` | `end_time` | `string (ISO 8601)` | Завершення події |
| `expectedGuests` | `expected_guests` | `integer` | Очікувана кількість гостей (`> 0`) |
| `budgetCents` | `budget_cents` | `integer` | Орієнтовний бюджет організатора (`>= 0`) |
| `status` | `status` | `EventStatus` | Життєвий цикл: `'draft' \| 'planned' \| 'active' \| 'completed' \| 'cancelled'` |
| `createdAt` | `created_at` | `string (ISO 8601)` | Час створення запису |

### 1.4. `Booking` та `BookingService` (Бронювання і знімки послуг)
| Поле (API `camelCase`) | Поле (БД `snake_case`) | Тип | Обмеження та опис |
| :--- | :--- | :--- | :--- |
| `id` | `id` | `UUID` | Первинний ключ бронювання |
| `eventId` | `event_id` | `UUID` | Зовнішній ключ на `events(id)` |
| `venueId` | `venue_id` | `UUID` | Зовнішній ключ на `venues(id)` |
| `status` | `status` | `BookingStatus` | Статус: `'pending' \| 'confirmed' \| 'cancelled'` |
| `venueRateSnapshotCents` | `venue_rate_snapshot_cents` | `integer` | Зафіксована ставка локації на момент створення бронювання |
| `discountPercent` | `discount_percent` | `integer` | Застосована знижка (`0` або `10`) |
| `totalCents` | `total_cents` | `integer` | Підсумковий кошторис у центах (`>= 0`) |
| `services` | `booking_services` | `BookingServiceItem[]` | Перелік замовлених послуг зі знімками цін (`unitPriceSnapshotCents`, `pricingTypeSnapshot`) |
| `createdAt` | `created_at` | `string (ISO 8601)` | Час створення запису |

---

## 2. Правила обчислень та переходів станів

1. **Тривалість події (`durationHours`):**
   - Обчислюється як `(endTime - startTime) / 3_600_000` (у годинах).
2. **Формула кошторису (`totalCents`):**
   - Вартість локації: `venueCost = Math.round(venue.hourlyRateCents * durationHours)`.
   - Вартість кожної унікальної послуги $i$:
     - якщо `priceType === 'fixed'`: `serviceCost_i = service.priceCents`;
     - якщо `priceType === 'hourly'`: `serviceCost_i = Math.round(service.priceCents * durationHours)`.
   - Базова сума: `baseCents = venueCost + sum(serviceCost_i)`.
   - Пакетна знижка: якщо кількість унікальних послуг `>= 3`, `discountPercent = 10` і `totalCents = Math.round(baseCents * 0.9)`; інакше `discountPercent = 0` і `totalCents = baseCents`.
3. **Допустимі переходи статусів `Event`:**
   - `draft` → `planned` (автоматично при підтвердженні бронювання або вручну) або `cancelled`.
   - `planned` → `active` або `cancelled` (каскадно скасовує активне бронювання події).
   - `active` → `completed` або `cancelled`.
   - `completed` та `cancelled` — термінальні стани (подальші переходи заборонені, повертається `422`).

---

## 3. Стандартизований формат помилок API

Усі помилки формуються єдиним глобальним обробником `setErrorHandler` і повертаються у форматі:

```json
{
  "error": {
    "code": "VENUE_SLOT_CONFLICT",
    "message": "Venue is already booked for the requested time range",
    "businessProcessId": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d"
  }
}
```

| HTTP-статус | Код помилки (`code`) | Коли виникає |
| :--- | :--- | :--- |
| `400 Bad Request` | `VALIDATION_ERROR` / `MISSING_USER_ID` | Помилка JSON Schema валідації або відсутній валідний заголовок `x-user-id` у `POST`/`PATCH` |
| `404 Not Found` | `ENTITY_NOT_FOUND` | Локацію, послугу, подію або бронювання не знайдено |
| `409 Conflict` | `VENUE_SLOT_CONFLICT` | Перетин часового інтервалу `[startTime, endTime)` з іншим `confirmed` бронюванням цієї локації |
| `422 Unprocessable Entity` | `CAPACITY_EXCEEDED` / `INVALID_STATE_TRANSITION` / `IDEMPOTENCY_KEY_CONFLICT` | Перевищено місткість локації, невалідний перехід статусу, неактивна локація або повторне використання `Idempotency-Key` з іншим тілом запиту |
| `503 Service Unavailable` | `DATABASE_UNAVAILABLE` | Втрата з'єднання або таймаут бази даних PostgreSQL |

---

## 4. Схема таблиць PostgreSQL (DDL)

- `venues (id UUID PK, name TEXT NOT NULL, capacity INT NOT NULL CHECK (capacity > 0), hourly_rate_cents INT NOT NULL CHECK (hourly_rate_cents >= 0), is_active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
- `services (id UUID PK, name TEXT NOT NULL, category TEXT NOT NULL, price_type TEXT NOT NULL CHECK (price_type IN ('fixed', 'hourly')), price_cents INT NOT NULL CHECK (price_cents >= 0), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
- `events (id UUID PK, organizer_id UUID NOT NULL, title TEXT NOT NULL, start_time TIMESTAMPTZ NOT NULL, end_time TIMESTAMPTZ NOT NULL, expected_guests INT NOT NULL CHECK (expected_guests > 0), budget_cents INT NOT NULL CHECK (budget_cents >= 0), status TEXT NOT NULL CHECK (status IN ('draft', 'planned', 'active', 'completed', 'cancelled')), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
- `bookings (id UUID PK, event_id UUID NOT NULL REFERENCES events(id), venue_id UUID NOT NULL REFERENCES venues(id), status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'cancelled')), venue_rate_snapshot_cents INT NOT NULL, discount_percent INT NOT NULL, total_cents INT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
- `booking_services (booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE, service_id UUID NOT NULL REFERENCES services(id), unit_price_snapshot_cents INT NOT NULL, pricing_type_snapshot TEXT NOT NULL, PRIMARY KEY (booking_id, service_id))`
- `idempotency_keys (idempotency_key TEXT NOT NULL, endpoint TEXT NOT NULL, request_hash TEXT NOT NULL, status_code INT NOT NULL, response_body JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (idempotency_key, endpoint))`
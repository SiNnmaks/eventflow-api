# EventFlow API — Специфікація Завдання 1 (Фундамент і структура)

## 1. Намір та межі (Scope)
**EventFlow API** — бекенд-сервіс для планування подій, підбору локацій і формування кошторису послуг підрядників.
- **У межах (In Scope, Лаб 1):** каркас Fastify-застосунку на TypeScript (ESM, `strict`), вертикальні модулі (`events`, `venues`, `services`, `bookings`), динамічний автолоадер (`node:fs/promises`) для `*.plugin.ts` та `*.routes.ts` із версіонованим префіксом `/api/v1/<module>`, валідація `env` при старті, healthcheck-ендпойнт, статичні перевірки (ESLint, Prettier, `tsc`), smoke-тести (Vitest), git-хуки (`husky` + `lint-staged`), документація та ADR.
- **Поза межами (Out of Scope, v1):** реєстрація/JWT-аутентифікація (ініціатор передається в заголовку `x-user-id`), інтеграція PostgreSQL (запланована на Лаб 2; драйвер `postgres` у Лаб 1 не встановлюється).

## 2. Модулі та модель даних (ER)
Система складається з 4 доменних модулів у `src/modules/` та спільного ядра `src/shared/`:
- `venues` — управління локаціями, місткістю та погодинними ставками.
- `services` — каталог послуг підрядників (`fixed` або `hourly` тарифікація).
- `events` — життєвий цикл подій (`draft` → `planned` → `active` → `completed` / `cancelled`).
- `bookings` — транзакційне бронювання локації та пакету послуг під подію.

```mermaid
erDiagram
    VENUES ||--o{ BOOKINGS : "hosts"
    EVENTS ||--o{ BOOKINGS : "has"
    BOOKINGS ||--|{ BOOKING_SERVICES : "includes"
    SERVICES ||--o{ BOOKING_SERVICES : "referenced_in"

    VENUES {
        uuid id PK
        string name
        int capacity
        int hourly_rate_cents
        boolean is_active
    }
    EVENTS {
        uuid id PK
        uuid organizer_id
        string title
        timestamp start_time
        timestamp end_time
        int expected_guests
        int budget_cents
        string status
    }
    SERVICES {
        uuid id PK
        string name
        string category
        string price_type "fixed | hourly"
        int price_cents
    }
    BOOKINGS {
        uuid id PK
        uuid event_id FK
        uuid venue_id FK
        string status "pending | confirmed | cancelled"
        int venue_rate_snapshot_cents
        int discount_percent
        int total_cents
    }
    BOOKING_SERVICES {
        uuid booking_id PK,FK
        uuid service_id PK,FK
        int unit_price_snapshot_cents
        string pricing_type_snapshot
    }
```

## 3. Ключові сценарії оновлення даних
Усі модульні HTTP-ендпойнти монтуються під версіонованим префіксом `/api/v1/<module>`:
1. **Створення та підтвердження бронювання (`bookings` → читає `events`, `venues`, `services`):**
   - Перевірка місткості: `event.expected_guests <= venue.capacity` (інакше `422 Unprocessable Entity`).
   - Перевірка доступності слоту: відсутність інших `confirmed` бронювань на `venue_id`, що перетинаються з інтервалом `[start_time, end_time)` (інакше `409 Conflict`).
   - Розрахунок кошторису (у центах/копійках, `integer`): `base = venue.hourly_rate * duration_hours + sum(fixed ? price : price * duration_hours)`.
   - Якщо унікальних послуг `>= 3`, застосовується знижка 10%: `total = Math.round(base * 0.9)`.
   - Фіксація цін у полях `*_snapshot_*`, переведення статусу `Booking` у `confirmed`, а `Event` — у `planned`.
2. **Зміна статусу події (`events`):** послідовні переходи `draft` → `planned` → `active` → `completed` або скасування (`cancelled`) із вивільненням слоту бронювання.

## 4. Критерії прийняття (Acceptance Criteria)
1. **Структура та автолоадер:** папки відповідають `ARCHITECTURE.md`; `src/app.ts` не містить статичних імпортів модулів, а динамічно сканує `src/modules/<name>/` (підтримуючи `*.plugin.ts` і `*.routes.ts` із префіксом `/api/v1/<name>`, як у `src/`, так і в скомпільованому `dist/`).
2. **Конфігурація та безпека залежностей:** `buildApp(config)` приймає валідований конфіг із `src/shared/config/env.ts`; у `.npmrc` зафіксовано `ignore-scripts=true`; у `package.json` немає невикористаних бібліотек (`postgres`, `axios` тощо).
3. **Конвеєр якості:** `npm run check` (форматування, лінтер, typecheck, smoke-тести, збірка) проходить із кодом `0`.
4. **Git-хуки:** скрипт `npm run hooks:install` налаштовує `core.hooksPath=.husky/_`; спроба закомітити код із помилкою лінтера або невідформатований файл блокується pre-commit хуком.
5. **Працездатність:** сервер стартує та відповідає `200 OK` на `GET /health` із відсортованим списком завантажених модулів (`["bookings", "events", "services", "venues"]`), а модульні маршрути доступні за префіксом `/api/v1/<module>`.
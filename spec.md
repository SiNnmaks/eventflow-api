# EventFlow API — Специфікація Завдання 1 (Фундамент і структура)

## 1. Намір та межі (Scope)
**EventFlow API** — бекенд-сервіс для планування подій, підбору локацій і формування кошторису послуг підрядників.
- **У межах (In Scope, Лаб 1):** каркас Fastify-застосунку на TypeScript (ESM, `strict`), вертикальні модулі (`events`, `venues`, `services`, `bookings`), автозавантаження плагінів/роутів, healthcheck-ендпойнт, статичні перевірки (ESLint, Prettier, `tsc`), smoke-тест (Vitest), git-хуки (`husky` + `lint-staged`), документація та ADR.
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
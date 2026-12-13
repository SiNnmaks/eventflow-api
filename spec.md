# EventFlow API — Специфікація Завдання 2 (Прототип → PostgreSQL)

## 1. Намір, етапи та рівні зберігання даних
Реалізувати повний цикл бізнес-операцій **EventFlow API** у два етапи без зміни HTTP-контракту:
- **Етап 2.1 (Прототип):** реалізація всіх ендпойнтів на in-memory сховищах (`Map` у `*.repo.ts`), включно з валідацією, бізнес-правилами, ідемпотентністю та трасуванням `businessProcessId`.
- **Етап 2.2 (БД):** заміна in-memory репозиторіїв на PostgreSQL (`postgres.js`, порт `5439` у Docker) із транзакціями, ретраями та fail-fast стартом.
- **Рівні даних (Тема 6):** персистентна OLTP-БД (PostgreSQL) — єдине джерело правди. Кешування доступності локацій не використовується через критичність застарілих даних (ризик overbooking); черги, OLAP та cold-архів — Out of Scope для v1.

## 2. HTTP API та сценарії поведінки
Для всіх `POST` та `PATCH` обов'язковий заголовок `x-user-id` (UUID, інакше `400`). Кожен запит отримує `businessProcessId` (UUID), що пишеться в усі логи (HTTP → сервіс → SQL).
- `POST /api/v1/venues`, `GET /api/v1/venues` — створення та список локацій (`capacity > 0`, `hourlyRateCents >= 0`).
- `POST /api/v1/services`, `GET /api/v1/services` — створення та список послуг (`priceType: 'fixed' | 'hourly'`, `priceCents >= 0`).
- `POST /api/v1/events`, `GET /api/v1/events` — створення (`endTime > startTime`, `expectedGuests > 0`, статус `draft`) та список подій.
- `PATCH /api/v1/events/:id/status` — переходи `draft → planned → active → completed` або `→ cancelled` (невалідний перехід → `422`). Перехід у `cancelled` автоматично переводить активне `confirmed`/`pending` бронювання події у `cancelled`.
- `POST /api/v1/bookings` (підтримує `Idempotency-Key`) — створення бронювання в статусі `pending` із фіксацією snapshot-цін та розрахунком кошторису: `base = venueRate * hours + sum(fixed ? price : price * hours)`; при `>= 3` унікальних послугах — знижка `10%` (`Math.round(base * 0.9)`). Перевищення `expectedGuests > venue.capacity` → `422`.
- `POST /api/v1/bookings/:id/confirm` (підтримує `Idempotency-Key`) — транзакційне підтвердження: блокування локації (`FOR UPDATE`), перевірка активності локації (`is_active`), перевірка відсутності перетину інтервалів `[start_time, end_time)` серед `confirmed` бронювань цієї локації (інакше `409 Conflict`), переведення `booking → confirmed` та `event → planned`.
- `POST /api/v1/bookings/:id/cancel` — скасування бронювання (`cancelled`).
- `GET /api/v1/bookings` — список бронювань із вкладеним масивом `services` (вибірка без N+1).

## 3. Схема БД PostgreSQL та ключові запити
Таблиці: `venues`, `services`, `events`, `bookings`, `booking_services (PK: booking_id, service_id)`, `idempotency_keys (PK: idempotency_key, endpoint)`.
- **Fail-fast старт:** `SELECT now();` під час ініціалізації пулу.
- **Перевірка локації та overbooking у транзакції:**
  ```sql
  SELECT id, capacity, is_active FROM venues WHERE id = $1 FOR UPDATE;
  -- Якщо is_active = false -> 422 VENUE_INACTIVE
  SELECT 1 FROM bookings b JOIN events e ON e.id = b.event_id
  WHERE b.venue_id = $1 AND b.status = 'confirmed' AND b.id <> $2
    AND e.start_time < $4 AND e.end_time > $3 LIMIT 1;
  ```
- **Конкурентна ідемпотентність:** вставка ключа через `INSERT INTO idempotency_keys (...) VALUES (...) ON CONFLICT (idempotency_key, endpoint) DO NOTHING`; за конфлікту — повторний `SELECT` і перевірка збігу `request_hash`.
- **Вибірка списку бронювань без N+1:** один запит `bookings` + один батч-запит `SELECT * FROM booking_services WHERE booking_id = ANY($1)`.

## 4. Сценарії помилок та критерії прийняття (Acceptance Criteria)
- **Сценарії помилок (єдиний глобальний `setErrorHandler`):** `400` (невалідний вхід / відсутній `x-user-id`), `404` (сутність не знайдена), `409` (зайнятий слот локації), `422` (перевищена місткість, неактивна локація `VENUE_INACTIVE`, невалідний перехід статусу, конфлікт `Idempotency-Key` з іншим payload), `503` (недоступність БД `ECONNREFUSED`/`57P01`). При `40001`/`40P01` — до 2 ретраїв транзакції.
- **Критерії прийняття:** (1) Етап 2.1 працює через HTTP API на статиці й закомічений окремо; (2) Етап 2.2 працює на PostgreSQL (порт `5439`) із конкурентно-безпечним `Idempotency-Key`; (3) SQL лише в `*.repo.ts`; (4) кожен лог включно з SQL-запитом і його результатом містить `businessProcessId`; (5) `npm run check` та `npm run test:integration` зелені; (6) аудит N+1, збоїв і розбіжностей зафіксовано в `DEFENSE-task2.md` із посиланням у `README.md`.
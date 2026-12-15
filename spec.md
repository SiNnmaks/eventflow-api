# EventFlow API — Специфікація Завдання 5 (Перформанс і винесення бібліотеки з DI)

## 1. Мета та межі обсягу (Scope)
- **Мета:** локалізувати вузькі місця (CPU, очікування пулу БД, плани запитів PostgreSQL) на реально запущеному `eventflow-api`, оптимізувати їх і винести найвразливіший модуль (`bookings`) в окрему типізовану бібліотеку `packages/booking-engine` із Dependency Injection.
- **Out of Scope:** фронтенд-аудит (Lighthouse / PageSpeed / web-vitals) не виконується, оскільки проєкт є headless REST API без користувацького інтерфейсу.

## 2. Тестовий датасет і сценарії навантаження
- **Генерація даних (`npm run db:seed:perf`):** ідемпотентне наповнення PostgreSQL 17 до **10 000** подій (`events`), **100 000** бронювань (`bookings`) та відповідних `venues`, `services`, `booking_services` із запуском `ANALYZE` після вставки.
- **Сценарії навантаження (3 повтори по 10–15 с кожен; метрики `p50`, `p95`, `p99`, `RPS`, розкид `min / median / max`):**
  1. **`S1` (Read/List):** запити `GET /api/v1/bookings?venueId=...&status=...&limit=20` та `GET /api/v1/events?venueId=...&from=...` — перевірка використання індексів та відсутності `Seq Scan` / повільного `OFFSET`.
  2. **`S2` (Write/Contention):** конкурентне створення бронювань `POST /api/v1/bookings` (транзакції з `FOR UPDATE`, перевірка перетину часових слотів, знижка 10% для ≥3 унікальних послуг, `Idempotency-Key`) при обмеженому пулі БД (`DB_POOL_MAX=10`) + фонові опитування `GET /health` для контролю голодування пулу (resource starvation).
  3. **`S3` (Analytics/Aggregation):** агрегація статистики завантаженості локацій та виручки (`GET /api/v1/analytics/venues-summary`) — виявлення дорогих групувань/сортувань або навантаження на Event Loop.

## 3. Профайлінг, аналіз БД та відтворюваність (`make load` / `make profile`)
- **Серверні метрики:** розклад часу запиту (`CPU` проти очікування вільного з'єднання в пулі БД), затримка Event Loop (`monitorEventLoopDelay()`), споживання пам'яті (`rss`, `heapUsed` до/після прогону) та CPU-профіль (`node --cpu-prof`).
- **Аналіз PostgreSQL:** зняття `EXPLAIN (ANALYZE, BUFFERS)` для гарячих запитів `S1–S3` до оптимізації (baseline) та після додавання цільових індексів / рефакторингу запитів.
- **Відтворювані цілі:**
  - `make load` (`npm run load`): перевіряє `/health`, фіксує `commitSha` з `GET /version`, виконує серію прогонів `S1–S3` (3 повтори) і формує зведений Markdown/JSON-звіт у `perf-results/`.
  - `make profile` (`npm run profile`): запускає сервер під `node --cpu-prof`, проганяє навантаження та зберігає звіт гарячих функцій V8 і пам'яті в `perf-results/`.

## 4. Винесення бібліотеки `packages/booking-engine` з DI
- **Структура пакета:** окремий workspace-модуль `packages/booking-engine` (`package.json`, `tsconfig.json`, публічний контракт у `src/index.ts`, власні unit-тести).
- **Чистий DI та ізоляція:**
  - Залежності (порти репозиторію/транзакцій, перевірка ідемпотентності, годинник, генератор UUID, логер) передаються виключно через конструктори/фабрики типізованих інтерфейсів.
  - Заборонено будь-які імпорти `fastify`, `postgres` або файлів із `src/` основного застосунку всередині `packages/booking-engine`.
  - Композиція реалізацій виконується у `src/shared/di/container.ts`.

## 5. Критерії прийняття (Acceptance Criteria)
1. Знято baseline-заміри (`S1–S3`, 3 повтори) та плани `EXPLAIN (ANALYZE, BUFFERS)` на датасеті 100k `bookings` / 10k `events`.
2. Знайдені боттлнеки усунуто (індекси в `migrations/indexes/`, оптимізація запитів/пулу), повторний прогін `make load` підтверджує покращення `p95`/`p99` і RPS.
3. Модуль бронювань винесено в `packages/booking-engine` із типізованим контрактом та DI; усі unit/integration/e2e тести, `npm run check`, `make load` і `make profile` виконуються успішно з фіксацією SHA з `/version`.
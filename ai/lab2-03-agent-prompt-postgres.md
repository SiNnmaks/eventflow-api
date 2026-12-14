Ти — автономний інженер-розробник. Твоє завдання — реалізувати ПІД-ЕТАП 2.2 (Інтеграція з PostgreSQL, транзакції, ідемпотентність, ретраї, наскрізне логування SQL-запитів та інтеграційні тести) для EventFlow API суворо відповідно до закомічених документів `spec.md`, `ARCHITECTURE.md`, `adr/0003-database-and-sql-access.md`, `adr/0004-dependency-management-and-tracing.md` та `docs/DATA-DEFINITIONS.md`.

ОБОВ'ЯЗКОВІ ПРАВИЛА РОБОТИ:
1. Не змінюй вхідні документи `spec.md`, `ARCHITECTURE.md`, `adr/*`, `standards/*`, `docs/*` та `ai/*`.
2. Працюй у поточній гілці `feat/lab2-prototype-and-db`. Роби логічно розділені атомарні коміти за стандартом Conventional Commits із трейлером:
   `Co-Authored-By: AI Coding Agent <agent@local>`
3. Суворо дотримуйся меж шарів:
   - `*.routes.ts` та `*.service.ts` НЕ мають містити SQL-запитів, транзакцій або імпортів з `postgres`.
   - Увесь SQL, транзакції (`sql.begin`), рядкові блокування (`FOR UPDATE`) та логіка ретраїв мають знаходитися виключно в `src/shared/db/*` та `src/modules/*/*.repo.ts`.
   - Не додавай ORM (Prisma, TypeORM, Drizzle тощо) — використовуй виключно `postgres` (`postgres.js`) зі SQL tagged templates.

ЩО ПОТРІБНО РЕАЛІЗУВАТИ (покроково з комітами):

Крок 1 (Інфраструктура PostgreSQL, Docker, міграції та конфігурація):
- Встанови пакет `postgres` (`npm install postgres`) та зафіксуй зміни у `package.json` і `package-lock.json`.
- Створи `docker-compose.yml` із сервісом `postgres:17-alpine` на ізольованому порту `5439:5432` (користувач `eventflow`, пароль `eventflow`, основна БД `eventflow`), healthcheck (`pg_isready -U eventflow -d eventflow`) та init-скриптом у `docker/postgres/init-dbs.sql`, який додатково створює тестову базу `eventflow_test` (щоб інтеграційні тести працювали в ізольованій БД).
- Онови `.env.example` та `src/shared/config/env.ts`: додай `STORAGE_MODE` (`'memory' | 'postgres'`, за замовчуванням `'memory'` для безпечного запуску тестів без БД) та `DATABASE_URL` (наприклад, `postgres://eventflow:eventflow@localhost:5439/eventflow`).
- Створи `migrations/001_init.sql` з DDL усіх 6 таблиць (`venues`, `services`, `events`, `bookings`, `booking_services`, `idempotency_keys`) згідно з `docs/DATA-DEFINITIONS.md` §4, включно з обмеженнями `CHECK`, `FOREIGN KEY` та індексом `idx_bookings_venue_status` на `(venue_id, status)` для оптимізації перевірки перетину слотів.
- Створи простий runner міграцій `src/shared/db/migrate.ts` (читає файли з `migrations/*.sql` у порядку сортування та виконує їх у БД, вказаній у `DATABASE_URL`) і додай у `package.json` скрипт `"db:migrate": "tsx src/shared/db/migrate.ts"`.
- Зроби коміт: `chore(db): add postgres driver, docker-compose on port 5439 and SQL migrations`.

Крок 2 (Пул БД, fail-fast старт, наскрізне SQL-логування та ретраї):
- Створи `src/shared/db/postgres.ts`:
  - Ініціалізація пулу `postgres(databaseUrl, { max: 10, idle_timeout: 20, connect_timeout: 5 })`.
  - Обов'язкова функція `verifyDatabaseConnection(sql)` на старті (`SELECT now()`): якщо БД недоступна, логує фатальну помилку і завершує процес з кодом `1` (`process.exit(1)` у `src/server.ts`).
  - Наскрізне логування **кожного SQL-запиту та його результату/помилки** через існуючий `AsyncLocalStorage`-логер (`src/shared/logger/logger.ts`), щоб кожен запис містив `businessProcessId` та `userId`: використай `debug`-колбек `postgres.js` (або типізовану обгортку виконання запитів), логуючи текст запиту, параметри/операцію, тривалість/кількість рядків або текст SQL-помилки, а також передбач лічильник виконаних запитів на поточний `businessProcessId` (це знадобиться для тесту на відсутність N+1).
  - Реалізуй утиліту `withTransactionRetry(fn, maxRetries = 2)`, яка повторює транзакцію з коротким експоненційним backoff при транзієнтних помилках PostgreSQL `40001` (`serialization_failure`) та `40P01` (`deadlock_detected`).
- Онови глобальний `setErrorHandler` у `src/app.ts`: помилки підключення/недоступності PostgreSQL (`ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`, `CONNECTION_ENDED`, `CONNECTION_DESTROYED` або SQLSTATE класу `08` / `57P01`) мають перехоплюватися, логуватися з `businessProcessId` та повертати клієнту `503 Service Unavailable` (`{ error: { code: 'DATABASE_UNAVAILABLE', message: '...', businessProcessId } }`).
- Зроби коміт: `feat(db): implement postgres pool with fail-fast check, ALS query logging and retry helper`.

Крок 3 (PostgreSQL-репозиторії, транзакція бронювання та перемикач у DI):
- Реалізуй PostgreSQL-версії всіх репозиторіїв у відповідних файлах `*.repo.ts` (зберігаючи існуючі інтерфейси та `InMemory` реалізації):
  1. `PostgresVenueRepository` (`src/modules/venues/venues.repo.ts`)
  2. `PostgresServiceRepository` (`src/modules/services/services.repo.ts`)
  3. `PostgresEventRepository` (`src/modules/events/events.repo.ts`) — включно з каскадним скасуванням пов'язаних `pending`/`confirmed` бронювань у транзакції при переході статусу події у `cancelled`.
  4. `PostgresBookingRepository` (`src/modules/bookings/bookings.repo.ts`):
     - `create`: у транзакції зберігає запис у `bookings` та всі позиції у `booking_services` зі snapshot-цінами, а також за наявності `Idempotency-Key` зберігає запис у `idempotency_keys` у межах тієї ж транзакції.
     - `confirm`: обгорнуто у `withTransactionRetry` + `sql.begin(...)`:
       1) Якщо передано `Idempotency-Key`, перевіряє `idempotency_keys` (при збігу `request_hash` повертає збережену відповідь без змін; при іншому `request_hash` кидає `422 IDEMPOTENCY_KEY_CONFLICT`).
       2) Виконує песимістичне блокування локації: `SELECT id, capacity, is_active FROM venues WHERE id = ${venueId} FOR UPDATE`.
       3) Перевіряє перетин часових інтервалів `[start_time, end_time)` серед `confirmed` бронювань цієї локації (`e.start_time < ${endTime} AND e.end_time > ${startTime}`): при перетині кидає `409 Conflict`.
       4) Перевіряє місткість локації (`expectedGuests <= capacity`, інакше `422`).
       5) Оновлює `bookings.status = 'confirmed'`, `events.status = 'planned'` та зберігає результат в `idempotency_keys` (якщо ключ передано) в одній транзакції.
     - `findAll` (`GET /api/v1/bookings`): реалізуй вибірку **без проблеми N+1** — один запит для `bookings` і один батч-запит для `booking_services` (`WHERE booking_id = ANY(${bookingIds})`) з групуванням у пам'яті.
  5. `PostgresIdempotencyRepository` (`src/modules/bookings/idempotency.repo.ts` або у `bookings.repo.ts`).
- Онови `src/shared/di/container.ts`, `src/app.ts` та `src/server.ts`: залежно від `config.STORAGE_MODE` (`'memory'` або `'postgres'`) створюються відповідні репозиторії та передаються в `buildApp(config, deps)`. При `STORAGE_MODE === 'postgres'` викликається `verifyDatabaseConnection(sql)` перед стартом HTTP-сервера і коректно закривається пул (`sql.end()`) при `app.close()` / graceful shutdown.
- Зроби коміт: `feat(db): implement Postgres repositories with FOR UPDATE transactions and batch loading`.

Крок 4 (Інтеграційні тести проти PostgreSQL та фінальна перевірка):
- Додай у `package.json` скрипт `"test:integration": "vitest run tests/integration"` (при цьому стандартний `npm run check` має продовжувати запускати швидкі тести у режимі `STORAGE_MODE=memory`, щоб конвеєр не залежав від зовнішнього Docker під час локального typecheck/smoke, а інтеграційні тести запускалися явно проти PostgreSQL).
- Створи `tests/integration/postgres-flows.test.ts`, який підключається до `postgres://eventflow:eventflow@localhost:5439/eventflow_test`, проганяє міграцію `migrations/001_init.sql`, очищує таблиці перед тестами (`TRUNCATE ... CASCADE`) і перевіряє на реальній БД:
  1. Повний E2E-цикл через `app.inject`: створення локації, 3 послуг (перевірка 10% знижки та snapshot цін), події, бронювання (`pending`), підтвердження (`confirmed`, подія стає `planned`).
  2. Перевірку overbooking (`409 Conflict`): створення другої події на той самий час і локацію та спроба підтвердити бронювання повертає `409` (також перевірити конкурентний запуск двох `Promise.all` підтверджень одночасно — рівно одне отримує `200`, інше `409`).
  3. Ідемпотентність (`Idempotency-Key`) в БД: повторний запит повертає збережену відповідь без створення дубліката в таблиці `bookings`, а запит із тим самим ключем та іншим тілом повертає `422`.
  4. Каскадне скасування: `PATCH /api/v1/events/:id/status` (`cancelled`) переводить підтверджене бронювання у `cancelled` в БД, вивільняючи слот локації.
  5. Відсутність N+1: при наявності 5 бронювань (по 3 послуги в кожному) виклик `GET /api/v1/bookings` виконує фіксовану кількість SQL-запитів (`<= 3`, а не `1 + 5`), що перевіряється через лічильник запитів із `businessProcessId`.
  6. Поведінку при збої БД: при закритому/недоступному пулі запит повертає `503 Service Unavailable` з `businessProcessId` у відповіді.
- Підніми контейнер (`docker compose up -d`), дочекайся готовності БД, виконай `npm run test:integration` та `npm run check`.
- Зроби коміт: `test(integration): add PostgreSQL integration tests for transactions, concurrency, N+1 and failures`.

Після завершення виведи:
1. `git log --oneline -n 6`
2. Результат `npm run check`
3. Результат `npm run test:integration`
Ти — автономний інженер-розробник. Твоє завдання — реалізувати ПІД-ЕТАП 2.1 (Робочий прототип на статичних даних in-memory без підключення БД) для EventFlow API суворо за документами `spec.md`, `ARCHITECTURE.md`, `adr/0004-dependency-management-and-tracing.md` та `docs/DATA-DEFINITIONS.md`.

ОБОВ'ЯЗКОВІ ПРАВИЛА:
1. Не змінюй файли `spec.md`, `ARCHITECTURE.md`, `adr/*`, `standards/*`, `docs/*` та `ai/*`.
2. Працюй у поточній гілці `feat/lab2-prototype-and-db`. Усі коміти роби за Conventional Commits із трейлером:
   `Co-Authored-By: AI Coding Agent <agent@local>`
3. На цьому під-етапі (2.1) НЕ встановлюй `postgres` і не створюй Docker/SQL файлів — сховище має працювати на типізованих `InMemory` репозиторіях (`Map`), реалізуючи інтерфейси репозиторіїв, щоб на наступному етапі їх можна було замінити на PostgreSQL без зміни `*.service.ts` та `*.routes.ts`.
4. Суворо дотримуйся поділу шарів:
   - `*.routes.ts` знає лише про HTTP та JSON Schema.
   - `*.service.ts` містить усю бізнес-логіку та оркестрацію; НЕ пиши `try/catch` у контролерах чи сервісах — усі помилки (`AppError`) мають спливати в єдиний глобальний `setErrorHandler`.
   - `*.repo.ts` містить інтерфейс репозиторію та його `InMemory` реалізацію.

ЩО ПОТРІБНО РЕАЛІЗУВАТИ:

Крок 1 (Контекст запиту `AsyncLocalStorage`, наскрізний логер, помилки та DI-реєстр):
- Створи `src/shared/context/request-context.ts` на `node:async_hooks` (`AsyncLocalStorage<{ businessProcessId: string; userId?: string }>`).
- Онови `src/shared/logger/logger.ts`: кожен виклик логера (`info`, `warn`, `error`, `debug`) має автоматично підмішувати `businessProcessId` (і `userId`, якщо є) з поточного `AsyncLocalStorage` (або `'system'` поза запитом).
- Онови `src/shared/errors/app-error.ts` (класи/фабрики для `400`, `404`, `409`, `422`, `503` із машинними кодами помилок) та глобальний `setErrorHandler` у `src/app.ts`, який завжди повертає `{ error: { code, message, businessProcessId } }`.
- Додай у `src/app.ts` кореневий `onRequest` хук, що ініціалізує `AsyncLocalStorage` (бере `x-business-process-id` або генерує `randomUUID()`, зчитує `x-user-id`) і виставляє заголовок відповіді `x-business-process-id`.
- Додай хук/перевірку заголовка `x-user-id` (валідний UUID) для всіх `POST` та `PATCH` запитів до `/api/v1/*` (інакше `400 Bad Request`).
- Створи `src/shared/di/container.ts` (або параметр `deps` у `buildApp`), що створює та надає екземпляри репозиторіїв (`venues`, `services`, `events`, `bookings`, `idempotency`) для всіх модулів.

Крок 2 (Повна бізнес-логіка та HTTP API на InMemory-репозиторіях):
- Реалізуй інтерфейси репозиторіїв, `InMemory` реалізації (з логуванням кожної операції сховища через наскрізний логер із `businessProcessId`), бізнес-сервіси та Fastify-роути з JSON Schema для всіх 4 модулів:
  1. `venues`: `POST /api/v1/venues`, `GET /api/v1/venues`.
  2. `services`: `POST /api/v1/services`, `GET /api/v1/services`.
  3. `events`: `POST /api/v1/events` (перевірка `endTime > startTime`, стартовий статус `draft`), `GET /api/v1/events`, `PATCH /api/v1/events/:id/status` (допустимі переходи `draft -> planned -> active -> completed`, а також `-> cancelled` з будь-якого незавершеного статусу; при `cancelled` автоматично скасовується пов'язане `confirmed`/`pending` бронювання події).
  4. `bookings`:
     - `POST /api/v1/bookings`: перевірка існування події, локації та всіх послуг; перевірка `event.expectedGuests <= venue.capacity` (інакше `422`); розрахунок кошторису за формулою з `spec.md` §2 (знижка 10% при `>= 3` унікальних послугах, цілі центи); фіксація snapshot-цін; статус `pending`. Підтримка `Idempotency-Key`.
     - `POST /api/v1/bookings/:id/confirm`: перевірка відсутності перетину часових інтервалів `[startTime, endTime)` для `venueId` серед інших `confirmed` бронювань (інакше `409 Conflict`); переведення `booking.status = 'confirmed'` та `event.status = 'planned'`. Підтримка `Idempotency-Key`.
     - `POST /api/v1/bookings/:id/cancel`: переведення `booking.status = 'cancelled'`.
     - `GET /api/v1/bookings`: повертає список бронювань із вкладеним масивом `services`.
- Реалізуй `InMemoryIdempotencyRepository` (збереження `(idempotencyKey, endpoint, requestHash, statusCode, responseBody)` через SHA-256; повернення збереженої відповіді при повторі або `422 IDEMPOTENCY_KEY_CONFLICT` при іншому payload).

Крок 3 (HTTP-тести прототипу та перевірка):
- Напиши повний набір HTTP-тестів у `tests/prototype/api-flows.test.ts` (через `app.inject`), що покриває всі сценарії: створення сутностей, розрахунок кошторису зі знижкою 10%, помилку місткості `422`, підтвердження бронювання, конфлікт перетину слотів `409`, скасування події `PATCH .../status` із каскадним скасуванням бронювання, ідемпотентність (`200/201` повтор і `422` при зміні тіла), відсутність `x-user-id` (`400`) та наявність `x-business-process-id` у відповіді та логах.
- Запусти `npm run check` (онови скрипт `test:smoke` або додай `test` у `package.json`, щоб `npm run check` ганяв усі тести).
- Зроби коміт(и) за Conventional Commits (напр. `feat(prototype): implement full HTTP API on in-memory repositories with AsyncLocalStorage tracing`).
- Виведи `git log --oneline -n 5` та результат `npm run check`.
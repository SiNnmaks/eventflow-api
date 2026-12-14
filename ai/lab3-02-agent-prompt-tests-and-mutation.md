Ти — автономний інженер-розробник. Твоє завдання — реалізувати Завдання 3 (трирівневе тестування: Unit + Integration + E2E, перевірка гілкового покриття, відтворюваний запуск однією командою `make test` / `npm test` та мутаційне тестування Stryker `make mutation`) для EventFlow API суворо за документами `spec.md` та `adr/0005-testing-and-mutation-strategy.md`.

ОБОВ'ЯЗКОВІ ПРАВИЛА:
1. Не змінюй вхідні документи `spec.md`, `ARCHITECTURE.md`, `adr/*`, `standards/*`, `docs/*`, `ai/*` та `Makefile`.
2. Працюй у поточній гілці `feat/lab3-testing-and-mutation`. Роби атомарні коміти за Conventional Commits із трейлером:
   `Co-Authored-By: AI Coding Agent <agent@local>`
3. Суворо дотримуйся правил Теми 7 (`РПЗнП.07`):
   - Жодного тестового чи in-memory коду в `src/`, написаного лише для тестів; доменні функції мають бути чистими й детермінованими (`now` передається параметром).
   - Не встановлюй фіксований поріг `100%` у конфігурації `vitest` coverage (закон Гудхарта), але налаштуй репортер покриття з відображенням гілок (`branches`).
   - Тести не повинні протікати між сценаріями або між двома послідовними запусками `make test`.

ЩО ПОТРІБНО РЕАЛІЗУВАТИ (покроково з комітами):

Крок 1 (Виділення чистих доменних модулів та залежностей тестування):
- Встанови dev-залежності для покриття та мутаційного тестування:
  `npm install -D @vitest/coverage-v8 @stryker-mutator/core @stryker-mutator/vitest-runner`
- Виділи чисту бізнес-логіку у два модулі без будь-яких імпортів БД/HTTP/часу:
  1. `src/modules/bookings/booking-pricing.ts`:
     - Розрахунок тривалості в годинах (із валідацією `endTime > startTime`, інакше `400/422`),
     - Розрахунок базової вартості локації (`venueHourlyRateCents * durationHours`),
     - Розрахунок вартості послуг (`fixed` vs `hourly`),
     - Перевірка унікальності списку послуг і застосування знижки `10%` при `>= 3` унікальних послугах із округленням `Math.round`,
     - Перевірка місткості (`expectedGuests <= venueCapacity` та `venueIsActive === true`).
     - Підключи ці чисті функції у `src/modules/bookings/bookings.service.ts`, не змінюючи зовнішній контракт API.
  2. `src/modules/events/event-status.ts`:
     - Машина станів події (`draft -> planned -> active -> completed`, `-> cancelled` із будь-якого незавершеного статусу, заборона переходів із `completed` та `cancelled`),
     - Валідація дат створення події (`endTime > startTime`, перевірка старту відносно переданого параметра `now: Date`).
     - Підключи ці функції у `src/modules/events/events.service.ts`.
- Зроби коміт: `refactor(domain): extract pure booking pricing and event status transition modules`.

Крок 2 (Три рівні тестів: `tests/unit`, `tests/integration`, `tests/e2e` та оркестратор `npm test`):
- Створи `vitest.config.ts`:
  - Увімкни `coverage` (`provider: 'v8'`, `reporter: ['text', 'json-summary']`, `include: ['src/modules/bookings/booking-pricing.ts', 'src/modules/events/event-status.ts']`, без штучних `thresholds: 100`).
  - Налаштуй послідовне виконання тестів (`fileParallelism: false`), щоб інтеграційні та E2E тести не конфліктували за PostgreSQL.
- Реалізуй три чітко розділені набори тестів:
  1. `tests/unit/booking-pricing.test.ts` та `tests/unit/event-status.test.ts`:
     - Повністю герметичні unit-тести (без мережі, БД і моків), що покривають усі гілки та граничні значення: 0/1/2/3/4 послуги, дублікати послуг, дробові години, `hourlyRateCents = 0`, межа місткості (`expectedGuests === capacity` vs `capacity + 1`), неактивна локація, усі дозволені та заборонені переходи статусів, валідація часових інтервалів із фіксованим `now`.
  2. `tests/integration/postgres-repositories.test.ts`:
     - Пряме тестування `Postgres*Repository` та утиліт `src/shared/db/postgres.ts` проти реального PostgreSQL 17 (`postgres://eventflow:eventflow@localhost:5439/eventflow_test`) з очищенням `TRUNCATE ... CASCADE` у `beforeEach`:
     - Підтвердження бронювання в транзакції з `FOR UPDATE` та конкурентний overbooking (`409`),
     - Конкурентна ідемпотентність (`Idempotency-Key` + `ON CONFLICT`),
     - Батч-завантаження послуг без N+1 (`<= 3` запити на 5 бронювань),
     - Каскадне скасування бронювань при скасуванні події.
  3. `tests/e2e/api-e2e.test.ts`:
     - Піднімає реальний HTTP-сервер Fastify на ефемерному порту (`const address = await app.listen({ port: 0, host: '127.0.0.1' })`) у режимі `STORAGE_MODE=postgres`, робить реальні HTTP-запити через `fetch` і перевіряє як HTTP-відповіді (включно з заголовком `x-business-process-id`), так і фактичний стан рядків у таблицях PostgreSQL:
     - Повний наскрізний сценарій: створення локації → створення 3 послуг → створення події → створення бронювання з `Idempotency-Key` → повтор запиту з тим самим ключем → підтвердження бронювання → перевірка статусів у БД (`bookings.status = 'confirmed'`, `events.status = 'planned'`) → спроба перехресного бронювання (`409`) → скасування події `PATCH /api/v1/events/:id/status` (`cancelled`) і перевірка, що бронювання в БД стало `cancelled` → перевірка `400` без `x-user-id` і `503` при збої БД.
- Створи кросплатформний раннер `scripts/run-all-tests.ts`:
  1. Виконує `docker compose up -d`.
  2. Очікує готовності PostgreSQL 17 на порту `5439` (до 30 спроб з інтервалом 500 мс).
  3. Застосовує міграції до обох БД (`eventflow` та `eventflow_test`).
  4. Послідовно запускає `vitest run tests/unit`, `vitest run tests/integration`, `vitest run tests/e2e`.
- Онови `package.json`:
  - `"test": "tsx scripts/run-all-tests.ts"`
  - `"test:unit": "vitest run tests/unit"`
  - `"test:integration": "vitest run tests/integration"`
  - `"test:e2e": "vitest run tests/e2e"`
  - `"test:coverage": "vitest run tests/unit --coverage"`
  - `"test:mutation": "stryker run"`
  - `"check"` залишається швидкою локальною перевіркою (`prettier`, `eslint`, `typecheck`, `test:unit`, `build`).
- Зроби коміт: `test(suite): add unit, integration, and E2E tests with single-command runner`.

Крок 3 (Налаштування та прогін мутаційного тестування Stryker):
- Створи `stryker.config.mjs`:
  - `testRunner: 'vitest'`,
  - `vitest: { configFile: 'vitest.config.ts' }`,
  - `coverageAnalysis: 'perTest'`,
  - `mutate: ['src/modules/bookings/booking-pricing.ts', 'src/modules/events/event-status.ts']`,
  - `reporters: ['clear-text', 'progress', 'json', 'html']`,
  - `jsonReporter: { fileName: 'reports/mutation/mutation.json' }`,
  - `htmlReporter: { fileName: 'reports/mutation/index.html' }`,
  - Додай `reports/` у `.gitignore`.
- Запусти `make test` **двічі поспіль** (`make test && make test`), переконайся, що обидва прогони зелені без протікання даних.
- Запусти `make test:coverage` (або `npm run test:coverage`) та `make mutation` (`npm run test:mutation`).
- Зроби коміт: `chore(test): configure Stryker mutation testing and coverage reporting`.

Після завершення ОБОВ'ЯЗКОВО виведи в консоль:
1. `git log --oneline -n 5`
2. Результат подвійного прогону `make test && make test`
3. Звіт покриття гілок (`npm run test:coverage`)
4. Повний консольний звіт Stryker (`npm run test:mutation`) із переліком усіх вижилих мутантів (файл, рядок, мутатор, оригінальний код → мутований код), щоб ми могли класифікувати кожного мутанта, провести аудит топ-3 слабких тестів та підсилити їх!

4. Економія контексту (Scope): НЕ перебирай і НЕ читай директорії `node_modules/`, `dist/`, `.git/`, старі файли в `ai/lab1-*`, `ai/lab2-*`, `adr/0001..0004` та `DEFENSE*.md`. Читай лише релевантні для завдання файли (`spec.md`, `adr/0005-testing-and-mutation-strategy.md`, `package.json`, `src/app.ts`, `src/shared/errors/app-error.ts`, `src/shared/db/postgres.ts` та модулі `src/modules/bookings/*`, `src/modules/events/*`).
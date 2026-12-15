Ти — автономний senior performance- та backend-інженер. Твоє завдання — виконати Завдання 5 (навантажувальне тестування, профайлінг, аналіз EXPLAIN ANALYZE у PostgreSQL 17, оптимізація виявлених боттлнеків та винесення найвразливішого модуля в окрему бібліотеку `packages/booking-engine` із чистим DI) для EventFlow API згідно зі `spec.md` та `adr/0007-booking-engine-library-and-di.md`.

ОБОВ'ЯЗКОВІ ПРАВИЛА:
1. Не змінюй вхідні документи `spec.md`, `ARCHITECTURE.md`, `adr/*`, `standards/*`, `docs/*` та `ai/*`.
2. Економія контексту (Scope): НЕ читай `node_modules/`, `dist/`, `.git/`, `reports/`, старі `ai/lab1..lab4-*`, `adr/0001..0006` та `DEFENSE*.md`. Читай лише релевантні файли коду (`package.json`, `tsconfig.json`, `Makefile`, `Dockerfile`, `docker-compose.yml`, `src/**`, `migrations/**`, `tests/**`).
3. Працюй у поточній гілці `feat/lab5-perf-and-di`. Роби атомарні коміти за Conventional Commits із трейлером:
   `Co-Authored-By: AI Coding Agent <agent@local>`
4. Усі заміри мають бути ЧЕСНИМИ й ВІДТВОРЮВАНИМИ на реально запущеному сервері + PostgreSQL 17 (не вигадуй цифри; запускай реальні команди та зберігай реальні артефакти в `perf-results/`).

ПОКРОКОВИЙ ПЛАН ВИКОНАННЯ (з комітами після кожного етапу):

Етап 1 — Інструментація, датасет 100k записів, `make load` / `make profile` та зняття BASELINE:
1. Створи ідемпотентний генератор навантажувального датасету `scripts/seed-perf.ts` (npm-скрипт `"db:seed:perf": "tsx scripts/seed-perf.ts"`):
   - Генерує батчами в PostgreSQL 17: 20 локацій (`venues`), 30 послуг (`services`), **10 000** подій (`events`) та **100 000** бронювань (`bookings`) із пов'язаними `booking_services` (різні статуси `confirmed`/`cancelled`/`pending`, різні дати та локації).
   - Наприкінці виконує `ANALYZE venues; ANALYZE services; ANALYZE events; ANALYZE bookings; ANALYZE booking_services;`, щоб статистика планувальника PostgreSQL була актуальною.
2. Додай легку телеметрію в застосунок (без зміни зовнішніх контрактів існуючих ендпойнтів):
   - Вимірювання часу очікування вільного з'єднання з пулу БД (`poolWaitMs`) та внутрішній збірник перцентилів/статистики запитів і пам'яті (`process.memoryUsage()`), а також аналітичний ендпойнт `GET /api/v1/analytics/venues-summary` (статистика бронювань і виручки по локаціях — сценарій `S3`), якщо такого ще немає (спершу навмисно реалізуй його неоптимально або без складеного індексу, щоб зафіксувати реальний боттлнек у baseline).
3. Створи відтворювані скрипти бенчмаркінгу та профайлінгу:
   - `scripts/perf-load.ts` (`npm run load`): піднімає або підключається до запущеного сервера, запитує `GET /version` (фіксує `commitSha`), перевіряє `GET /health`, виконує по **3 повтори** (по 10 с кожен) для сценаріїв:
     - `S1`: читання та фільтрація `GET /api/v1/bookings` і `GET /api/v1/events`
     - `S2`: конкурентне створення бронювань `POST /api/v1/bookings` (із паралельним фоновим опитуванням `GET /health` для вимірювання деградації latency при конкуренції за пул)
     - `S3`: агрегація `GET /api/v1/analytics/venues-summary`
   - Рахує для кожного сценарію: `p50`, `p95`, `p99`, `RPS`, розкид між 3 повторами (`min / median / max`), `CPU vs pool wait`, Event Loop lag (`monitorEventLoopDelay`) та RAM (`rss`, `heapUsed`).
   - Також виконує `EXPLAIN (ANALYZE, BUFFERS)` у PostgreSQL 17 для ключових SQL-запитів `S1`, `S2`, `S3` і зберігає плани та звіт у `perf-results/baseline-report.md` та `perf-results/baseline-metrics.json` (а якщо передано прапорець `--mode=optimized`, зберігає у `perf-results/optimized-report.md` та `perf-results/optimized-metrics.json`).
   - `scripts/perf-profile.ts` (`npm run profile`): запускає сервер з прапорцем `node --cpu-prof --cpu-prof-dir=perf-results`, проганяє навантаження `S1–S3`, зупиняє сервер штатно для запису `.cpuprofile`, парсить `.cpuprofile` у зручне зведення топ-10 гарячих функцій за self-time / total-time та зберігає звіт у `perf-results/cpu-profile-summary.md`.
4. Додай у `Makefile` цілі `load` (`npm run load`) та `profile` (`npm run profile`), додай `perf-results/*.cpuprofile` у `.gitignore` (але залиш `perf-results/*.md` і `perf-results/*.json` відстежуваними як докази вимірів).
5. Підніми локальний PostgreSQL (через `docker compose up -d postgres`), накати міграції, виконай `npm run db:seed:perf` і запусти **baseline** прогін (`make load` та `make profile`), зберігши `perf-results/baseline-report.md` та `perf-results/cpu-profile-summary.md`.
6. Зроби коміт: `perf(bench): add 100k dataset seeder, load/profile harness and baseline measurements`.

Етап 2 — Оптимізація виявлених боттлнеків (БД + пул/запити) та повторний прогін:
1. На основі реальних планів `EXPLAIN (ANALYZE, BUFFERS)` та метрик baseline додай цільові неблокуючі індекси у `migrations/indexes/` (`CREATE INDEX CONCURRENTLY IF NOT EXISTS ...`) для пришвидшення пошуку конфліктів слотів (`bookings` за `venue_id, start_time, end_time, status`), фільтрації/сортування списку бронювань та аналітичної агрегації, а також оптимізуй SQL-запити / роботу з пулом (усунення N+1 або зайвих запитів у транзакції).
2. Накати нові індекси (`npm run db:migrate`), виконай `ANALYZE` та запусти **optimized** прогін (`npm run load -- --mode=optimized` і `make profile`), згенерувавши порівняльну таблицю «Baseline vs Optimized» у `perf-results/comparison.md`.
3. Зроби коміт: `perf(db): add concurrent composite indexes and optimize hot query paths`.

Етап 3 — Винесення найвразливішого модуля в окрему бібліотеку `packages/booking-engine` із DI:
1. Налаштуй npm workspaces у кореневому `package.json` (`"workspaces": ["packages/*"]`) та створи ізольований пакет `packages/booking-engine`:
   - `packages/booking-engine/package.json` (`name: "@eventflow/booking-engine"`, `main`, `types`, `exports`, скрипт `build` та `test`).
   - `packages/booking-engine/tsconfig.json` (сувора типізація, без залежності від кореневого `src/`).
   - `packages/booking-engine/src/ports.ts`: типізовані інтерфейси портів (`BookingRepositoryPort`, `TransactionRunnerPort`, `IdempotencyStorePort`, `ClockPort`, `IdGeneratorPort`, `LoggerPort`) і доменні типи/помилки (`CreateBookingInput`, `BookingEntity`, `BookingDomainError` тощо).
   - `packages/booking-engine/src/booking-service.ts`: чиста реалізація бізнес-логіки бронювань (валідація слотів, перевірка конфліктів, розрахунок вартості та знижки 10% за ≥3 унікальних послуг, ідемпотентність), що приймає залежності виключно через конструктор/фабрику `createBookingEngine(deps)`.
   - `packages/booking-engine/src/index.ts`: публічний типізований контракт бібліотеки.
   - `packages/booking-engine/tests/booking-engine.test.ts`: ізольовані unit-тести бібліотеки з мок-портами.
   - Перевір, що всередині `packages/booking-engine` НЕМАЄ жодного імпорту `fastify`, `postgres` чи файлів із кореневого `src/`.
2. У головному застосунку (`src/`):
   - Створи композиційний корінь `src/shared/di/container.ts`, який створює адаптери (PostgreSQL або In-Memory) та інстанціює `@eventflow/booking-engine`.
   - Переведи HTTP-роути бронювань (`src/modules/bookings/...`) на використання інтерфейсу `@eventflow/booking-engine` із DI-контейнера.
   - Переконайся, що `Dockerfile` копіює `packages/` і збирає `@eventflow/booking-engine` перед збіркою основного застосунку.
3. Запусти повну перевірку:
   - `npm run check` (форматування, лінт, typecheck, unit-тести, build)
   - `npm test` (усі рівні тестів: library unit + app unit + integration + e2e)
   - Фінальний контрольний прогін `make load` та `make profile` після рефакторингу DI.
4. Зроби коміт: `refactor(bookings): extract @eventflow/booking-engine workspace library with DI`.

Після завершення виведи:
1. `git log --oneline -n 6`
2. Ключові цифри порівняння Baseline vs Optimized (`p50/p95/p99`, `RPS`, `min/median/max`, `EXPLAIN ANALYZE` до/після) та SHA з `GET /version`
3. Підтвердження проходження `npm run check`, `npm test`, `make load` та `make profile`.
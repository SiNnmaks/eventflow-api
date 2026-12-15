Ти — автономний інженер-розробник. Твоє завдання — реалізувати Завдання 4 (GitHub Actions CI, CD на Render staging, zero-downtime міграції у 3 фази, production Dockerfile, публічні ендпойнти `GET /version` та `GET /health`) для EventFlow API суворо за документами `spec.md` та `adr/0006-ci-cd-and-staging-deployment.md`.

ОБОВ'ЯЗКОВІ ПРАВИЛА:
1. Не змінюй вхідні документи `spec.md`, `ARCHITECTURE.md`, `adr/*`, `standards/*`, `docs/*`, `ai/*` та `Makefile`.
2. Економія контексту (Scope): НЕ читай директорії `node_modules/`, `dist/`, `.git/`, `reports/`, старі файли `ai/lab1-*`, `ai/lab2-*`, `ai/lab3-*`, `adr/0001..0005` та `DEFENSE*.md`. Читай лише релевантні для завдання файли (`spec.md`, `adr/0006-ci-cd-and-staging-deployment.md`, `package.json`, `src/app.ts`, `src/server.ts`, `src/shared/config/env.ts`, `src/shared/db/migrate.ts`, `src/shared/db/postgres.ts`, `migrations/001_init.sql`, `docker-compose.yml`).
3. Працюй у поточній гілці `feat/lab4-ci-cd-and-staging`. Роби атомарні коміти за Conventional Commits із трейлером:
   `Co-Authored-By: AI Coding Agent <agent@local>`
4. Межі безпеки: CI не повинен використовувати SSH або секрети БД staging/prod.

ЩО ПОТРІБНО РЕАЛІЗУВАТИ (покроково з комітами):

Крок 1 (Розділення міграцій на 3 фази без простою: structural → indexes → seed):
- Реорганізуй міграції відповідно до `spec.md` §2:
  1. `migrations/structural/001_init_tables.sql`: створення всіх 6 таблиць (`venues`, `services`, `events`, `bookings`, `booking_services`, `idempotency_keys`) та обмежень `CHECK`/`FK` без індексу `idx_bookings_venue_status`.
  2. `migrations/indexes/001_bookings_venue_status_idx.sql`: створення індексу `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bookings_venue_status ON bookings (venue_id, status);` (поза транзакцією!).
  3. Видали застарілий `migrations/001_init.sql` (або онови посилання на нього в `scripts/run-all-tests.ts` та `tests/integration/*`, щоб усі тести та раннер використовували оновлений міграційний runner).
- Онови `src/shared/db/migrate.ts`:
  - Реалізуй таблицю обліку `schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` для ідемпотентного виконання міграцій.
  - Фаза 1: виконує файли з `migrations/structural/*.sql` у транзакції (`sql.begin`).
  - Фаза 2: виконує кожну SQL-інструкцію з `migrations/indexes/*.sql` **поза транзакцією** (напряму через `sql.unsafe(...)`), що необхідно для `CREATE INDEX CONCURRENTLY` у PostgreSQL.
  - Підтримай CLI-прапорці або окремі функції (`migrateStructural`, `migrateIndexes`, `runAllMigrations`), а також npm-скрипти:
    - `"db:migrate": "tsx src/shared/db/migrate.ts"`
    - `"db:migrate:structural": "tsx src/shared/db/migrate.ts --structural"`
    - `"db:migrate:indexes": "tsx src/shared/db/migrate.ts --indexes"`
- Створи окремий скрипт початкового наповнення `scripts/seed.ts` (ідемпотентне додавання 2 демо-локацій та 3 послуг через `ON CONFLICT DO NOTHING`) та додай у `package.json` скрипт `"db:seed": "tsx scripts/seed.ts"`. Переконайся, що `db:seed` НЕ викликається автоматично в `migrate.ts` або при старті сервера.
- Зроби коміт: `feat(db): split migrations into structural, concurrent indexes, and standalone seed`.

Крок 2 (Публічні ендпойнти `GET /version` та `GET /health` + тести):
- Онови `src/shared/config/env.ts`: додай `APP_VERSION` (за замовчуванням `'1.0.0'`) та `APP_COMMIT_SHA` (зчитує `process.env.APP_COMMIT_SHA || process.env.RENDER_GIT_COMMIT || 'unknown'`).
- Реалізуй публічні маршрути (без вимоги заголовка `x-user-id`):
  1. `GET /version`: повертає `200 OK` зі структурою:
     `{ service: 'eventflow-api', version: config.APP_VERSION, commitSha: config.APP_COMMIT_SHA, environment: config.NODE_ENV }`.
  2. `GET /health`:
     - У режимі `postgres` виконує `SELECT now()` через пул БД, вимірює `latencyMs` і повертає `200 OK`: `{ status: 'ok', db: { reachable: true, latencyMs }, uptimeSec: Math.floor(process.uptime()) }`; при помилці БД повертає `503 Service Unavailable`: `{ status: 'degraded', db: { reachable: false, latencyMs: null }, uptimeSec: Math.floor(process.uptime()) }`.
     - У режимі `memory` повертає `200 OK`: `{ status: 'ok', db: { reachable: true, latencyMs: 0 }, uptimeSec: Math.floor(process.uptime()) }`.
- Додай unit/HTTP-тести для `/version` та `/health` (у т.ч. `503` при збої БД) у `tests/unit/health-version.test.ts` та додай перевірку `GET /version` і `GET /health` в `tests/e2e/api-e2e.test.ts`.
- Зроби коміт: `feat(api): add public /version and /health readiness endpoints`.

Крок 3 (Production Dockerfile, entrypoint міграцій та конфігурація Render):
- Створи multi-stage `Dockerfile`:
  - Stage `builder`: `node:22-alpine`, копіює `package*.json`, встановлює залежності, копіює `tsconfig.json` та `src/`, виконує `npm run build` і `npm prune --omit=dev`.
  - Stage `runtime`: `node:22-alpine`, запускається від не-root користувача `node`, копіює `node_modules`, `dist/`, `migrations/`, `scripts/docker-entrypoint.sh` та `package.json`.
  - Створи `scripts/docker-entrypoint.sh` (із правами виконання та LF line endings): якщо `STORAGE_MODE=postgres`, послідовно запускає структурні міграції та неблокуючі міграції індексів (`node dist/shared/db/migrate.js`), після чого запускає `exec node dist/server.js`.
  - Додай `HEALTHCHECK` на `http://127.0.0.1:${PORT:-3000}/health`.
- Створи `.dockerignore` (`node_modules`, `dist`, `.git`, `reports`, `ai`, `tests`, `.env*`).
- Створи `render.yaml` (Render Infrastructure-as-Code Blueprint) для сервісу `eventflow-api` (`runtime: docker`, `dockerfilePath: ./Dockerfile`, `healthCheckPath: /health`, `autoDeploy: true`, змінні `NODE_ENV=production`, `STORAGE_MODE=postgres`, `PORT=3000`, `DATABASE_URL` із керованої БД `eventflow-db`).
- Зроби коміт: `build(docker): add multi-stage production Dockerfile with startup migrations and Render blueprint`.

Крок 4 (GitHub Actions CI/CD workflows та перевірка):
- Додай `npm run format:check` (`prettier --check .`) у `package.json` (якщо ще не названий так) і створи `.github/workflows/ci.yml`:
  - Тригер: `pull_request` (у гілку `main`) та `push` (у гілку `main`).
  - Job 1 `commitlint`: перевіряє повідомлення всіх комітів у PR (або останнього коміту на push) на відповідність формату Conventional Commits (`^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9-]+\))?: .+`).
  - Job 2 `quality-and-build`: `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`.
  - Job 3 `tests`: піднімає сервіс-контейнер `postgres:17-alpine` (`POSTGRES_USER=eventflow`, `POSTGRES_PASSWORD=eventflow`, `POSTGRES_DB=eventflow_test`, порт `5432` у межах мережі джоби), накатує міграції (`npm run db:migrate`) та виконує `npm run test:unit`, `npm run test:integration`, `npm run test:e2e`.
- Створи `.github/workflows/cd-staging.yml`:
  - Тригер: `push` у гілку `main` (після злиття PR).
  - Без SSH і без доступу до БД: якщо задано секрет `RENDER_DEPLOY_HOOK_URL`, викликає `curl -fsS -X POST "$RENDER_DEPLOY_HOOK_URL"` для запуску деплою (інакше логує, що використовується нативний Git auto-deploy Render), і якщо задано `STAGING_BASE_URL`, виконує зовнішню перевірку готовності (`curl` з ретраями на `$STAGING_BASE_URL/health` та `$STAGING_BASE_URL/version`, звіряючи `commitSha` з `$GITHUB_SHA`).
- Переконайся, що Git зберігає executable-біт на `scripts/docker-entrypoint.sh` (`git update-index --chmod=+x scripts/docker-entrypoint.sh`).
- Запусти `npm test` та `npm run check` локально, переконайся, що все зелене.
- Зроби коміт: `ci(github): add blocking CI pipeline and Render staging CD workflow`.
У tests/integration/*.test.ts та tests/e2e/api-e2e.test.ts зчитуй process.env.DATABASE_URL ?? 'postgres://eventflow:eventflow@localhost:5439/eventflow_test', а в .github/workflows/ci.yml у джобі tests передай DATABASE_URL: postgres://eventflow:eventflow@localhost:5432/eventflow_test (або прокинь порт сервісу 5439:5432).

Після завершення виведи:
1. `git log --oneline -n 6`
2. Результати `npm run check` та `npm test`
3. Список створених/оновлених конфігураційних файлів для CI/CD і Docker.
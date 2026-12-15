# Звіт до захисту Завдання 4 — CI/CD, контейнеризація та розгортання Staging (`eventflow-api`)

- **Виконавець:** Сидорчук Максим Миколайович, група ІС-42 (ФІОТ, НТУУ «КПІ ім. Ігоря Сікорського»)
- **Репозиторій:** `https://github.com/SiNnmaks/eventflow-api`
- **Робоча гілка та PR:** `feat/lab4-ci-cd-and-staging` → `main` (**PR #4**, злито комітом `b3f8f7ba69411bb4311a10cfac37d6d53fceea0d`)
- **Публічний Staging URL (Render):** `https://eventflow-api-pg17.onrender.com`

---

## 1. Архітектура конвеєра CI/CD та розгортання

### Контейнеризація та старт сервісу

- **Multi-stage `Dockerfile`** (на базі `node:22-alpine`):
  - стадія `build`: встановлення всіх залежностей (`npm ci`) та компіляція TypeScript (`npm run build`);
  - стадія `runtime`: копіювання лише production-залежностей, скомпільованого `dist/`, директорії `migrations/` і скрипту `scripts/docker-entrypoint.sh`.
- **Автоматичні міграції при запуску (`scripts/docker-entrypoint.sh`):** перед стартом HTTP-сервера `node dist/server.js` виконується `node dist/shared/db/migrate.js`, що застосовує SQL-міграції у строгому порядку (`migrations/structural` → `migrations/indexes`) та фіксує їх у таблиці `schema_migrations`.
- **Розділення міграцій та наповнення (`npm run db:migrate` / `npm run db:seed`):** тестові дані (seed) винесено в окремий скрипт `scripts/seed.ts` і не запускаються автоматично у `production`/staging-середовищі.

### Перевірки якості та тестів у CI (`.github/workflows/ci.yml`)

Запускається на кожен `pull_request` та `push` у `main` і складається з трьох незалежних обов'язкових джобів:

1. **`commitlint`** — перевіряє кожен коміт PR-гілки (`origin/${{ github.base_ref }}..${{ github.event.pull_request.head.sha }}`) на відповідність формату Conventional Commits (`feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert`).
2. **`quality-and-build`** — запускає `npm ci`, `npm run format:check` (Prettier), `npm run lint` (ESLint), `npm run typecheck` (`tsc --noEmit`) та `npm run build` (`tsc`).
3. **`tests`** — піднімає ізольований сервісний контейнер `postgres:17-alpine` із healthcheck `pg_isready`, виконує `npm run db:migrate` та проганяє всі три рівні тестів: `test:unit`, `test:integration`, `test:e2e`.

### Continuous Deployment та перевірка ревізії (`.github/workflows/cd-staging.yml` + `render.yaml`)

- Інфраструктура описана як код у **`render.yaml`** (Blueprint): керована БД `eventflow-db` (PostgreSQL, план `free`) та веб-сервіс `eventflow-api-pg17` (runtime `docker`, план `free`, `healthCheckPath: /health`, автопередача `RENDER_GIT_COMMIT` у `APP_COMMIT_SHA`).
- Після пушу в `main` CD-воркфлоу очікує готовності `GET $STAGING_BASE_URL/health` та звіряє поле `.commitSha` на `GET $STAGING_BASE_URL/version` із `$GITHUB_SHA`.

---

## 2. Докази працездатності та блокування неякісних змін

1. **Захист гілки `main` (GitHub Branch Ruleset):**
   - Увімкнено обов'язковий Pull Request перед злиттям (`Require a pull request before merging`) та обов'язкове проходження трьох статус-чеків (`commitlint`, `quality-and-build`, `tests`) із порожнім `Bypass list`.
2. **Підтвердження блокування CI на невалідному коміті:**
   - У тестовій гілці `test/ci-gate-check` створено коміт **`b69ba71`** (`wip: intentional bad commit to verify CI gate`, із `--no-verify` в обхід локального Husky).
   - На GitHub перевірка **`CI / commitlint (pull_request)`** впала за 6 секунд із позначкою `Required`, а кнопка **Merge pull request** була заблокована правилом захисту гілки `main` (тестовий PR закрито без злиття, гілку видалено).
3. **Успішне злиття PR #4 та деплой на Render:**
   - Після проходження всіх трьох чеків PR #4 влито в `main` комітом **`b3f8f7ba69411bb4311a10cfac37d6d53fceea0d`**.
   - Зовнішня перевірка публічних ендпойнтів на Render (`STAGING_BASE_URL=https://eventflow-api-pg17.onrender.com`):
     - **`GET /health` (`200 OK`):**
       ```json
       {
         "status": "ok",
         "db": { "reachable": true, "latencyMs": 1 },
         "uptimeSec": 1291
       }
       ```
     - **`GET /version` (`200 OK`):**
       ```json
       {
         "service": "eventflow-api",
         "version": "1.0.0",
         "commitSha": "b3f8f7ba69411bb4311a10cfac37d6d53fceea0d",
         "environment": "production"
       }
       ```

---

## 3. Топ-3 реальні інженерні проблеми, знайдені та виправлені під час роботи

1. **Помилка резолвінгу директорії `migrations/` усередині скомпільованого Docker-контейнера (`9f5019a`):**
   - _Симптом:_ У runtime-образі скомпільований код лежить у `/app/dist/shared/db/migrate.js`, через що відносний пошук міграцій відносно `import.meta.url` звертався до неіснуючого `/app/dist/migrations`.
   - _Виправлення:_ У `src/shared/db/migrate.ts` додано пошук директорії `migrations/` відносно `process.cwd()` з fallback на рівень вище від `dist/`, що однаково працює як для `tsx` у розробці, так і для скомпільованого `node dist/...` у контейнері.
2. **Перевірка синтетичного merge-коміту GitHub у `commitlint` на події `pull_request`:**
   - _Симптом:_ На події `pull_request` змінна `$GITHUB_SHA` вказує на віртуальний коміт `Merge <head> into <base>`, створений GitHub для прев'ю, через що `commitlint` відхиляв валідний PR.
   - _Виправлення:_ У `.github/workflows/ci.yml` змінено діапазон перевірки на `git rev-list --no-merges "origin/${{ github.base_ref }}..${{ github.event.pull_request.head.sha }}"`, щоб перевірялися виключно реальні коміти автора PR.
3. **Недоступність `/health` та `/version` при вимкненому `x-user-id` заголовку (`tests/unit/health-version.test.ts`):**
   - _Симптом:_ Платформа Render і зовнішні healthcheck-проби виконують `GET /health` без бізнес-заголовків `x-user-id`, тоді як бізнес-ендпойнти `/api/v1/*` вимагають валідний UUID для write-запитів.
   - _Виправлення:_ Публічні технічні ендпойнти `/health` (перевіряє з'єднання з БД запитом `SELECT now()` і повертає `200`/`503`) та `/version` зареєстровано поза префіксом `/api/v1` без вимоги авторизаційних заголовків і покрито окремим unit-тестом.

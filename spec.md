# EventFlow API — Специфікація Завдання 4 (CI/CD, міграції без простою та Staging)

## 1. Перевірки в CI та політика мерджу
- **Захист гілки `main` (Branch Protection Policy):**
  - Прямий `push` у `main` заблокований; усі зміни потрапляють у `main` виключно через **Pull Request**.
  - Мердж заблокований, доки не пройдуть усі обов'язкові статус-чеки GitHub Actions (`Require status checks to pass before merging`):
    1. **`commitlint`:** перевірка всіх комітів у PR на відповідність стандарту Conventional Commits (`feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert`).
    2. **`quality-and-build`:** форматування (`npm run format:check`), статичний аналіз (`npm run lint`), перевірка типів (`npm run typecheck`) та компіляція (`npm run build`).
    3. **`tests`:** прогін усіх трьох рівнів тестів (`test:unit`, `test:integration`, `test:e2e`) проти сервіс-контейнера `postgres:17` у GitHub Actions із накатом міграцій.
- **Межі доступу CI/CD (Zero-Trust Security):**
  - CI-раннер **не має** мережевого доступу або облікових даних до баз даних `staging` чи `production`.
  - GitHub Actions **не використовує SSH** для підключення до хостів `staging`/`production` чи перезапуску контейнерів.

## 2. Ціль CD, Blue-Green розгортання та міграції без простою
- **Ціль CD (Staging):** при злитті PR (або `push`) у гілку `main` автоматично запускається CD-конвеєр (GitHub Actions CD + автодеплой Render Web Service), який збирає Docker-образ і розгортає нову версію на публічному HTTPS-домені staging.
- **Blue-Green / Zero-Downtime перемикання:**
  - Новий контейнер піднімається паралельно зі старим, виконує вбудовані міграції при старті, і платформа перемикає зовнішній HTTPS-трафік на новий інстанс **лише після** успішної відповіді `200 OK` від `GET /health`. До цього моменту трафік обслуговує попередня версія.
- **Міграції без простою (3 ізольовані фази):**
  1. **Структурні міграції (`migrations/structural/*.sql`):** атомарні DDL-зміни схеми (таблиці, колонки, обмеження) виконуються в транзакції з таблицею обліку `schema_migrations`.
  2. **Міграції індексів (`migrations/indexes/*.sql`):** важкі індекси створюються за допомогою `CREATE INDEX CONCURRENTLY IF NOT EXISTS` **поза транзакцією**, щоб не блокувати операції читання/запису на живій БД та не викликати цикл падінь по таймауту.
  3. **Початкове наповнення (`scripts/seed.ts`, `npm run db:seed`):** повністю відокремлено від раннера міграцій і ніколи не викликається автоматично під час старту контейнера.
  - Обидва кроки міграцій (`structural` → `indexes`) упаковані в Docker-образ і запускаються однаковим entrypoint-скриптом як на `staging`, так і на `production`.

## 3. Публічні ендпойнти спостережуваності (`/version` та `/health`)
Обидва маршрути не вимагають заголовка `x-user-id`:
- **`GET /version` (`200 OK`):**
  ```json
  {
    "service": "eventflow-api",
    "version": "1.0.0",
    "commitSha": "a1b2c3d...",
    "environment": "staging"
  }
  Значення commitSha зчитується зі змінних середовища APP_COMMIT_SHA або RENDER_GIT_COMMIT (fallback: 'unknown').

GET /health (200 OK або 503 Service Unavailable):

Виконує легкий запит SELECT now() через пул PostgreSQL (у режимі postgres) із вимірюванням латентності latencyMs.

При успіху повертає 200 OK: { "status": "ok", "db": { "reachable": true, "latencyMs": 2 }, "uptimeSec": 15 }.

При недоступності БД повертає 503 Service Unavailable: { "status": "degraded", "db": { "reachable": false, "latencyMs": null }, "uptimeSec": 15 }.

4. Критерії прийняття (Acceptance Criteria)
Конфігурація GitHub Actions CI (.github/workflows/ci.yml) виконує commitlint, quality-and-build та tests без секретів staging/prod і без SSH.

Захист гілки main увімкнено; проведено аудит із навмисним порушенням у PR, яке заблокувало мердж.

Міграції розділено на migrations/structural/, migrations/indexes/ (CONCURRENTLY) та scripts/seed.ts; Dockerfile запускає міграції при старті контейнера.

Публічні ендпойнти GET /version та GET /health працюють і покриті тестами.

Авто-деплой на Render розгорнув актуальний коміт із main, GET <STAGING_URL>/version повертає SHA задеплоєного коміту; результати зафіксовані у DEFENSE-task4.md.
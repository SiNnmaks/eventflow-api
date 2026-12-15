# ADR-0006: Вибір GitHub Actions CI, Render (Blue-Green) та розділених міграцій без простою

- **Status:** Accepted
- **Date:** 2026-12-14

## Context (Problem Statement)
Для безпечної доставки змін у EventFlow API (Завдання 4) необхідно гарантувати, що жоден PR із порушенням стилю, типів, тестів або формату комітів не потрапить у `main`, а кожен злитий коміт автоматично розгортається на публічний HTTPS-стейдж без доступу CI-раннера до продакшн/стейдж БД, без SSH і без простою під час міграцій.

## Decision Drivers
- Ізоляція прав (Zero-Trust): компрометація CI-раннера не дає доступу до серверів чи баз даних staging/production.
- Zero-downtime оновлення та міграції: захист від блокування таблиць при створенні індексів (`CREATE INDEX CONCURRENTLY`) та перемикання трафіку лише після readiness-перевірки `/health`.
- Відтворюваність середовища через єдиний production `Dockerfile` і підтвердження задеплоєної ревізії через `GET /version`.

## Considered Options
1. **GitHub Actions CI + Render Web Service (Docker + Managed PostgreSQL) + міграції при старті контейнера (3 фази):**
   - *Плюси:* нативна інтеграція з GitHub Branch Protection; у CI піднімається ефемерний `postgres:17` без будь-яких зовнішніх секретів БД; Render збирає той самий `Dockerfile`, вбудовано підтримує zero-downtime / blue-green деплой за `/health`, автоматично прокидає `RENDER_GIT_COMMIT` і не потребує SSH.
   - *Мінуси:* на безкоштовному тарифі Render можливий cold-start після простою (вирішується регулярним зовнішнім health-check пінгом).
2. **GitHub Actions + власний VPS із деплоєм через `appleboy/ssh-action` та `docker compose pull`:**
   - *Плюси:* повний контроль над сервером.
   - *Мінуси:* прямо суперечить вимозі безпеки §8.9 (необхідність зберігати приватний SSH-ключ сервера в GitHub Secrets) та потребує ручного налаштування Nginx/Caddy для blue-green перемикання.
3. **Запуск міграцій напряму з GitHub Actions кроку (`npx tsx migrate.ts` проти `STAGING_DATABASE_URL`):**
   - *Плюси:* міграція відбувається до старту контейнера.
   - *Мінуси:* порушує межу доступу CI (раннер отримує credentials до БД staging/prod) і створює розбіжність між механізмом міграцій у CI та всередині контейнера.

## Decision
Обрано **Варіант 1**:
- **CI:** GitHub Actions (`.github/workflows/ci.yml`) із сервіс-контейнером `postgres:17`, перевіркою Conventional Commits (`commitlint`), лінтером, білдом та всіма рівнями тестів.
- **CD & Staging:** Render Web Service на базі production `Dockerfile` (та опційний CD-workflow `.github/workflows/cd-staging.yml` для тригера Render Deploy Hook / пост-деплой верифікації `/health` і `/version` ззовні після `push` у `main`).
- **Міграції:** три окремі етапи (`structural` у транзакції → `indexes` через `CREATE INDEX CONCURRENTLY` поза транзакцією → окремий `db:seed`), де перші два виконуються entrypoint-ом контейнера перед запуском HTTP-сервера.

## Consequences
- **Позитивні:** відсутні SSH-ключі та credentials staging/prod БД у CI; однаковий механізм міграцій у всіх середовищах; прозора верифікація версії на стейджі через `GET /version`.
- **Негативні / Ризики:** довгі індекси можуть затримати старт нового контейнера до завершення `CONCURRENTLY`, проте старий контейнер продовжує приймати трафік без простою завдяки health-check політиці платформи.
# Слід роботи з AI — Завдання 4 (CI/CD, zero-downtime міграції та staging)

## 1. Початковий намір автора
- Налаштувати GitHub Actions CI, який блокує мердж брудних PR у `main`, і автоматичний CD на публічний staging після злиття в `main` без прямого доступу CI-раннера до БД staging/prod та без SSH на сервер.
- Забезпечити zero-downtime розгортання: розділити міграції на блокуючу структуру, неблокуючі індекси (`CREATE INDEX CONCURRENTLY`) та окремий `seed`, запускати міграції всередині контейнера при старті, додати публічні ендпойнти `GET /version` (із SHA коміту) та `GET /health` для blue-green перемикання трафіку.

## 2. Уточнювальні запитання AI-аналітика та рішення автора
1. **Платформа публічного Staging та БД:**
   - *Рішення:* Обрано **Render** (Web Service з multi-stage `Dockerfile` + керований PostgreSQL; опційно конфігурований `render.yaml` Blueprint та Deploy Hook). Render автоматично деплоїть кожен коміт у `main` без SSH, запускає контейнер із вбудованими міграціями, чекає `200 OK` на `GET /health` і лише після цього перемикає HTTPS-трафік зі старої версії на нову (blue-green / zero-downtime). SHA коміту передається через `APP_COMMIT_SHA` / `RENDER_GIT_COMMIT`.
2. **Контракт публічних ендпойнтів `/version` та `/health` і поділ міграцій:**
   - *Рішення:* Обидва ендпойнти доступні без заголовка `x-user-id`:
     - `GET /version` → `{ "service": "eventflow-api", "version": "1.0.0", "commitSha": "<APP_COMMIT_SHA>", "environment": "<NODE_ENV>" }`
     - `GET /health` → `200 OK` (`503` при збої БД): `{ "status": "ok", "db": { "reachable": true, "latencyMs": <number> }, "uptimeSec": <number> }`
   - Міграції розділено на 3 кроки: (1) `migrations/structural/` (DDL таблиць у транзакції), (2) `migrations/indexes/` (`CREATE INDEX CONCURRENTLY` поза транзакцією), (3) `scripts/seed.ts` (`npm run db:seed`), відокремлений від автостарту контейнера.
3. **Політика мерджу та склад перевірок у GitHub Actions CI:**
   - *Рішення:* Прямі пуші у `main` заборонено через Branch Protection; злиття можливе лише через Pull Request після проходження трьох обов'язкових перевірок: `commitlint` (Conventional Commits), `quality-and-build` (`prettier`, `eslint`, `tsc --noEmit`, `build`) та `tests` (`unit` + `integration` + `e2e` на сервісі `postgres:17`).
4. **Артефакти захисту:**
   - *Рішення:* Звіт зберігається у корені репозиторію як `DEFENSE-task4.md` (із посиланням у `README.md`) та дублюється в прикріплений Google Doc у Classroom після перевірки блокування брудного PR і запиту `GET <STAGING_URL>/version`.
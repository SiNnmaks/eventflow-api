# EventFlow API

EventFlow API is a TypeScript and Fastify modular monolith for planning events,
selecting venues, and building service budgets. It includes four vertical
domain slices: venues, services, events, and bookings.

## Current capabilities

The API supports two storage modes: `memory` for local development and
`postgres` for persistent storage. The PostgreSQL service runs through Docker
Compose and is exposed on port `5439`.

## Documentation

- [Project specification](spec.md)
- [System architecture](ARCHITECTURE.md)
- [Architecture decisions](adr/)
- [Engineering guidelines](standards/GUIDELINES.md)
- [Deployment and local run](docs/DEPLOYMENT.md)
- [Data definitions](docs/DATA-DEFINITIONS.md)
- [Defense report: Task 1](DEFENSE.md)
- [Defense report: Task 2](DEFENSE-task2.md)

## Repository structure

```text
src/
  app.ts, server.ts
  shared/                 Configuration, errors, logging, DB, and common types
  modules/
    venues/               Venue domain slice
    services/             Service catalog slice
    events/                Event lifecycle slice
    bookings/              Booking and idempotency workflows
migrations/                PostgreSQL schema migrations
tests/
  smoke/                   In-memory health and API smoke tests
  integration/             PostgreSQL workflow tests
```

Routes are versioned under `/api/v1/<module>`. `GET /health` reports the
application status and the modules loaded by the filesystem autoloader.

## Requirements and commands

Use Node.js 20 or newer and npm 10 or newer.

```bash
npm ci
cp .env.example .env
npm run dev
```

To run against PostgreSQL, start the Compose database and apply migrations:

```bash
docker compose up -d postgres
npm run db:migrate
npm run test:integration
```

Available checks and runtime commands:

```bash
npm run check       # format, lint, types, smoke tests, and build
npm run test:smoke
npm run build
npm start
```

Configuration is read from `NODE_ENV`, `HOST`, `PORT`, `LOG_LEVEL`,
`STORAGE_MODE`, and `DATABASE_URL`.

## Тестування та верифікація (Завдання 3)

- **Повний прогін (Docker PostgreSQL 17 + міграції + unit + integration + E2E):** `make test` або `npm test`
- **Покриття гілок доменної логіки (`@vitest/coverage-v8`):** `npm run test:coverage`
- **Мутаційне тестування (`Stryker`):** `make mutation` або `npm run test:mutation`

## Звіти захисту (DEFENSE)

- [DEFENSE.md](./DEFENSE.md) — Завдання 1 (Постановка задачі та архітектура)
- [DEFENSE-task2.md](./DEFENSE-task2.md) — Завдання 2 (Прототип → PostgreSQL)
- [DEFENSE-task3.md](./DEFENSE-task3.md) — Завдання 3 (Тестування і верифікація)
  Markdown

## CI/CD та Staging-середовище (Завдання 4)

- **Публічний Staging URL:** `https://eventflow-api-pg17.onrender.com`
- **Технічні ендпойнти моніторингу (без `x-user-id`):**
  - `GET /health` — перевірка життєздатності сервісу та доступності PostgreSQL (`200 OK` або `503 Service Unavailable`).
  - `GET /version` — повертає назву сервісу, версію пакета, `commitSha` задеплоєної ревізії та `environment`.
- **Локальний запуск у Docker:**
  ```bash
  docker build -t eventflow-api .
  docker run --rm -p 3000:3000 -e STORAGE_MODE=memory eventflow-api
  ```

Міграції та наповнення БД:

npm run db:migrate — застосування SQL-міграцій (migrations/structural, migrations/indexes).

npm run db:seed — наповнення БД початковими довідковими даними (запускається окремо від міграцій).

## Перформанс-тестування та бібліотека `@eventflow/booking-engine` (Завдання 5)

- **Звіт захисту та результати вимірів:** [`DEFENSE-task5.md`](./DEFENSE-task5.md), детальні звіти бенчмарків — [`perf-results/comparison.md`](./perf-results/comparison.md) та [`perf-results/cpu-profile-summary.md`](./perf-results/cpu-profile-summary.md).
- **Ізольована бібліотека бронювань:** `packages/booking-engine` (`@eventflow/booking-engine`) — містить доменну логіку бронювання, перевірку слотів, розрахунок знижок та ідемпотентність із конструкторним DI (`src/shared/di/container.ts`) без залежностей від Fastify чи драйвера БД.
- **Відтворення навантажувального тестування та профайлінгу (PostgreSQL 17):**
  ```bash
  npm run db:seed:perf
  npm run load -- --mode=optimized
  npm run profile
  ```

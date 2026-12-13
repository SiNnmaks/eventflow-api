# EventFlow API

EventFlow API is a backend foundation for planning events, choosing venues, and
building service budgets. This repository starts the project as a TypeScript
Fastify modular monolith with four domain slices: venues, services, events, and
bookings.

## Documentation

- [Project specification](spec.md)
- [System architecture](ARCHITECTURE.md)
- [Architecture decisions](adr/)
- [Engineering guidelines](standards/GUIDELINES.md)
- [Deployment and local run](docs/DEPLOYMENT.md)
- [Data definitions](docs/DATA-DEFINITIONS.md)

## Repository structure

```text
src/
  app.ts, server.ts
  shared/                 Shared configuration, errors, logging, and types
  modules/
    venues/               Venue contracts, repository, service, and routes
    services/             Service catalog slice
    events/               Event lifecycle slice
    bookings/             Booking orchestration slice
tests/smoke/              Fastify health endpoint smoke test
```

Each domain module exposes its public API from `index.ts`. Module routes are
registered under `/<module>`; `GET /health` reports the application status and
registered module names.

## Requirements and commands

Use Node.js 20 or newer and npm 10 or newer.

```bash
npm ci
cp .env.example .env
npm run dev
```

Available checks and runtime commands:

```bash
npm run check       # format, lint, types, smoke test, and build
npm run test:smoke
npm run build
npm start
```

Configuration is read from `NODE_ENV`, `HOST`, `PORT`, and `LOG_LEVEL`. The
first project stage does not connect to PostgreSQL; persistence is planned for
the next stage.

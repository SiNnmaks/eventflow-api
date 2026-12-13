Ти — автономний інженер-розробник. Твоє завдання — реалізувати фундамент і структуру проєкту EventFlow API суворо відповідно до закомічених у репозиторії документів: `spec.md`, `ARCHITECTURE.md`, `adr/0001-modular-monolith-and-vertical-slices.md`, `adr/0002-fastify-and-dependency-policy.md`, `standards/GUIDELINES.md`, `docs/DEPLOYMENT.md` та `docs/DATA-DEFINITIONS.md`.

ОБОВ'ЯЗКОВІ ПРАВИЛА РОБОТИ:
1. Не змінюй файли `spec.md`, `ai/*` та `adr/*` — вони є вхідною специфікацією власника проєкту.
2. Працюй у поточній гілці `feat/lab1-foundation`. Роби атомарні, логічно розділені коміти за стандартом Conventional Commits і обов'язково додавай до кожного коміту трейлер:
   `Co-Authored-By: AI Coding Agent <agent@local>`
3. Політика залежностей:
   - Створи `.npmrc` із `ignore-scripts=true` та `save-exact=false`.
   - НЕ встановлюй `postgres`, `axios` або інші зайві пакети (згідно з `spec.md` §1 та ADR-0002).
   - Використовуй Node.js ESM (`"type": "module"`), TypeScript із `"strict": true`, Fastify, Vitest, ESLint (`typescript-eslint`), Prettier, Husky та `lint-staged`.

ЩО ПОТРІБНО РЕАЛІЗУВАТИ (покроково з комітами):

Крок 1 (Ініціалізація конфігурації та залежностей):
- Створи `.gitignore` (виключити `node_modules/`, `dist/`, `.env`, coverage), `.npmrc`, `.env.example`, `tsconfig.json` (`strict: true`, `noUncheckedIndexedAccess: true`, `moduleResolution: "NodeNext"`), `.prettierrc`, `eslint.config.js` (flat config з перевіркою невикористаних змінних/імпортів та забороною перехресних імпортів внутрішніх файлів `modules/*/*.repo.js`).
- Створи `package.json` зі скриптами: `dev`, `build`, `start`, `lint`, `format`, `format:check`, `typecheck`, `test:smoke`, `check` (послідовний запуск `format:check`, `lint`, `typecheck`, `test:smoke`, `build`).
- Встанови залежності (`npm install`) та зафіксуй `package-lock.json`.
- Зроби коміт: `chore: initialize project configuration, TypeScript, linter and formatter`.

Крок 2 (Каркас застосунку та вертикальні слайси):
- Створи `src/shared/` (`config/env.ts`, `errors/app-error.ts`, `logger/logger.ts`, `types/common.ts`) згідно з `ARCHITECTURE.md` та `docs/DATA-DEFINITIONS.md`.
- Створи 4 вертикальні модулі в `src/modules/`: `venues`, `services`, `events`, `bookings`. У кожному модулі мають бути файли `<name>.types.ts`, `<name>.repo.ts`, `<name>.service.ts`, `<name>.routes.ts` (із базовим тестовим або health/info роутом модуля) та `index.ts`.
- Реалізуй `src/app.ts` (ініціалізація Fastify з Pino-логером, глобальний `setErrorHandler` для `AppError` і непередбачених помилок, автозавантаження плагінів і роутів із `src/modules/`, а також кореневий роут `GET /health`, який повертає `{ status: "ok", modules: [...] }`) та `src/server.ts`.
- Зроби коміт: `feat: scaffold modular monolith structure with vertical slices and autoload`.

Крок 3 (Smoke-тест, Git-хуки та README.md):
- Напиши мінімальний smoke-тест `tests/smoke/health.test.ts` на Vitest (перевіряє `app.inject({ method: 'GET', url: '/health' })` -> статус 200 і перелік усіх 4 модулів).
- Налаштуй Husky (`pre-commit` із `npx lint-staged` та `pre-push` із `npm run check`). Перевір, що права на виконання хуків встановлено коректно.
- Створи інформативний `README.md` з описом ідеї EventFlow API, структури репозиторію, навігацією по документації (`spec.md`, `ARCHITECTURE.md`, `adr/`, `standards/`, `docs/`) та командами запуску.
- Запусти `npm run check` і переконайся, що всі етапи проходять без помилок.
- Зроби коміт: `test: add health smoke test, git hooks and project README`.

Після завершення виведи:
1. Дерево створених файлів.
2. Лог комітів (`git log --oneline -n 5`).
3. Результат виконання `npm run check`.
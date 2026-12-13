Виконай фікс-ітерацію за оновленою вхідною документацією (`spec.md`, `ARCHITECTURE.md`, `standards/GUIDELINES.md`, `docs/DEPLOYMENT.md`) та результатами рев'ю в `ai/03-review-and-fixes.md`.

ОБОВ'ЯЗКОВІ ПРАВИЛА:

1. Не змінюй файли `spec.md`, `ARCHITECTURE.md`, `standards/*`, `docs/*`, `adr/*` та `ai/*`.
2. Працюй у поточній гілці `feat/lab1-foundation`. Зроби один чистий фікс-коміт із трейлером:
   `Co-Authored-By: AI Coding Agent <agent@local>`
3. Не додавай жодних нових npm-пакетів (використовуй лише вбудовані модулі Node.js `node:fs/promises`, `node:path`, `node:url`).

ЗАДАЧІ НА ВИПРАВЛЕННЯ:

1. **Справжній автолоадер у `src/app.ts`:**
   - Прибери статичні імпорти `venuesRoutes`, `servicesRoutes`, `eventsRoutes`, `bookingsRoutes` та захардкоджений масив модулів.
   - Реалізуй динамічний автолоадер на `node:fs/promises` + `fileURLToPath(new URL('./modules', import.meta.url))`:
     - Зчитуй усі директорії в `modules/`, відсортовані за абеткою.
     - Визначай поточне розширення коду за `import.meta.url` (`.ts` або `.js`), щоб лоадер однаково працював і під Vitest/tsx (`src/`), і після збірки (`dist/`), ігноруючи `.d.ts` та `.map`.
     - Для кожного модуля спочатку реєструй усі файли `*.plugin.{ts,js}` (якщо є), а потім усі `*.routes.{ts,js}` із префіксом `/api/v1/${moduleName}`.
     - Перевір, що динамічний `import(pathToFileURL(filePath).href)` коректно підтримує `default` або іменований експорт Fastify-плагіна.
   - Ендпойнт `GET /health` має повертати `{ status: "ok", modules: loadedModules }`, де `loadedModules` формується динамічно автолоадером (`["bookings", "events", "services", "venues"]`).

2. **Підключення валідованого `env.ts`:**
   - Функція `buildApp(config?: AppConfig)` у `src/app.ts` має приймати конфігурацію з `src/shared/config/env.ts` (за замовчуванням `loadEnv()`), налаштовувати рівень логера (`config.LOG_LEVEL`) та використовуватися в `src/server.ts` (`config.PORT`, `config.HOST`).

3. **Скрипт активації хуків у `package.json`:**
   - Додай у `scripts` команду `"hooks:install": "husky"` (залишаючи `"prepare": "husky"`).
   - Виконай `npm run hooks:install` і перевір `git config core.hooksPath`.

4. **Оновлення тестів (`tests/smoke/health.test.ts`):**
   - Онови smoke-тест на `GET /health` (перевірка відсортованого динамічного списку `["bookings", "events", "services", "venues"]`).
   - Додай інтеграційну smoke-перевірку автозавантаження та префіксів `/api/v1/venues`, `/api/v1/services`, `/api/v1/events`, `/api/v1/bookings` (запит до модульного маршруту повертає `200 OK`, а старий префікс `/venues` без `/api/v1` повертає `404`).

5. **Фінальна перевірка та коміт:**
   - Запусти `npm run check` (включно зі збіркою `dist/`) і переконайся, що всі кроки проходять без помилок.
   - Зроби фікс-коміт: `fix(app): implement fs-based module autoloader, /api/v1 prefixes and env config wiring`.
   - Виведи `git log --oneline -n 6` та результат `npm run check`.

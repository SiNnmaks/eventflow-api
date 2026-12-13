# Рев'ю першої генерації AI та оновлення входу — Завдання 1

## Перевірені артефакти
- Коміти генерації: `e193634`, `ddc8ec4`, `2039bd6` (`src/app.ts`, `package.json`, `tests/smoke/health.test.ts`).

## Знайдені розбіжності зі `spec.md` та виправлення через вхід
1. **Хардкод імпортів замість автозавантаження (`src/app.ts`):**
   - *Проблема:* Агент імпортував 4 модулі вручну (`venuesRoutes` тощо), захардкодив масив імен модулів для `/health` і не реалізував підтримку `*.plugin.ts`.
   - *Зміна входу:* У `spec.md` (§1, §4) та `ARCHITECTURE.md` (§3) деталізовано алгоритм автолоадера на базі вбудованого `node:fs/promises` + `import.meta.url` (підтримка `*.plugin.ts` та `*.routes.ts`, коректна робота з `.ts` у dev/test та `.js` у `dist/`).
2. **Неактивні git-хуки при `ignore-scripts=true` (`package.json` / `.npmrc`):**
   - *Проблема:* Політика `ignore-scripts=true` блокує автоматичний запуск `"prepare": "husky"` при `npm ci` / `npm install`, тому в свіжому клоні `core.hooksPath` не встановлюється.
   - *Зміна входу:* У `standards/GUIDELINES.md` (§4), `docs/DEPLOYMENT.md` (§2) та `spec.md` (§4) додано обов'язковий скрипт `npm run hooks:install` (`husky`) та перевірку `git config core.hooksPath`.
3. **Відсутність версіонування префіксів API та ігнорування `env.ts` (`src/app.ts`):**
   - *Проблема:* Роути монтувалися на `/${name}` замість `/api/v1/${name}`, а валідований конфіг із `src/shared/config/env.ts` не передавався в `buildApp()`.
   - *Зміна входу:* У `spec.md` (§3, §4) та `ARCHITECTURE.md` (§3) зафіксовано версіонований базовий префікс `/api/v1/<module>` і передачу типізованого об'єкта `AppConfig` у `buildApp(config)`.
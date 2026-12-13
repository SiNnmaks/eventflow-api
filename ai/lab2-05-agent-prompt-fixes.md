Виконай фікс-ітерацію за оновленою специфікацією `spec.md` (§3, §4) та рев'ю в `ai/lab2-04-review-and-fixes.md`.

ОБОВ'ЯЗКОВІ ПРАВИЛА:
1. Не змінюй файли `spec.md`, `ARCHITECTURE.md`, `adr/*`, `standards/*`, `docs/*` та `ai/*`.
2. Працюй у поточній гілці `feat/lab2-prototype-and-db`. Зроби один чистий фікс-коміт із трейлером:
   `Co-Authored-By: AI Coding Agent <agent@local>`
3. Не додавай нових npm-пакетів.

ЗАДАЧІ НА ВИПРАВЛЕННЯ:
1. **Конкурентно-безпечне збереження `Idempotency-Key` (`src/modules/bookings/bookings.repo.ts`):**
   - У `saveIdempotencyRecord` (всередині `PostgresBookingRepository`) заміни звичайний `INSERT INTO idempotency_keys` на:
     `INSERT INTO idempotency_keys (idempotency_key, endpoint, request_hash, status_code, response_body) VALUES (...) ON CONFLICT (idempotency_key, endpoint) DO NOTHING RETURNING idempotency_key`.
   - Якщо `INSERT` повернув 0 рядків (конкурентний запит встиг вставити цей ключ раніше), прочитай існуючий рядок із `idempotency_keys`:
     - якщо `existing.request_hash !== record.requestHash` — кинь `422 IDEMPOTENCY_KEY_CONFLICT`;
     - якщо `request_hash` збігається — поверни збережений результат (`existing.status_code`, `existing.response_body`), щоб обидва паралельні однакові запити завершилися успішно без `23505 unique_violation`.
2. **Безпечне керування підпискою `diagnostics_channel` (`src/shared/db/postgres.ts`):**
   - Забезпеч коректне відписування/очищення посилання на `activeLogger` під час закриття клієнта (`sql.end()`), щоб повторне створення клієнта в тестах не залишало застарілий стан.
3. **Тест на конкурентний `Idempotency-Key` (`tests/integration/postgres-flows.test.ts`):**
   - Додай інтеграційний тест, який надсилає два одночасні `Promise.all` запити `POST /api/v1/bookings` з однаковим `Idempotency-Key` та однаковим тілом — обидва повертають `201`, а в таблиці `bookings` створюється рівно 1 запис.
4. **Оновлення `README.md`:**
   - Онови опис поточного стану проєкту: вкажи підтримку двох режимів сховища (`memory` та `postgres` через Docker Compose на порту `5439`), команди `npm run db:migrate`, `npm run test:integration` та прямі посилання на звіти захисту: `DEFENSE.md` (Завдання 1) і `DEFENSE-task2.md` (Завдання 2).
5. **Перевірка та коміт:**
   - Виконай `npm run check` та `npm run test:integration` (переконайся, що контейнер PostgreSQL запущений).
   - Зроби коміт: `fix(db): handle concurrent idempotency key race condition and update README`.
   - Виведи `git log --oneline -n 4` та результати обох команд перевірки.
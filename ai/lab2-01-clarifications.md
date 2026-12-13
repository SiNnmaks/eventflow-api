# Слід роботи з AI — Завдання 2 (Прототип → Інтеграція з БД)

## 1. Початковий намір автора
- **Двоетапна реалізація:** спершу повний HTTP API на статичних in-memory даних (`Map`), окремий коміт і перевірка сценаріїв; далі заміна сховища на PostgreSQL (`postgres` / `postgres.js` зі SQL tagged templates без ORM) у Docker на порту `5439`.
- **Шари та декомпозиція:** `routes` (HTTP + JSON Schema) → `services` (бізнес-операції) → `repositories` (доступ до даних / SQL і транзакції). Декомпозиція зупинена на 4 модулях; `booking_services` реалізується всередині модуля `bookings` як сутність-зв'язок зі snapshot-цінами.
- **Композиція та трасування:** ін'єкція залежностей репозиторіїв через `buildApp(deps)` + `AsyncLocalStorage` для наскрізного `businessProcessId` та `userId` у кожному рядку логу (включно з SQL-операціями) + єдиний глобальний `setErrorHandler`.

## 2. Уточнювальні запитання AI-аналітика та рішення автора
1. **Контракт HTTP-ендпойнтів (спільний для статики та БД):**
   - *Рішення:* Реалізуємо `POST/GET /api/v1/venues`, `POST/GET /api/v1/services`, `POST/GET /api/v1/events`, `PATCH /api/v1/events/:id/status` (скасування події `cancelled` автоматично скасовує її активне `confirmed` бронювання), `POST /api/v1/bookings`, `POST /api/v1/bookings/:id/confirm`, `POST /api/v1/bookings/:id/cancel`, `GET /api/v1/bookings` (з масивом послуг без N+1). Для всіх `POST` і `PATCH` обов'язковий заголовок `x-user-id` (UUID), інакше `400 Bad Request`.
2. **Ідемпотентність (`Idempotency-Key`):**
   - *Рішення:* Підтримується на `POST /api/v1/bookings` та `POST /api/v1/bookings/:id/confirm`. Зберігаємо `(idempotency_key, endpoint, request_hash, status_code, response_body, created_at)` у таблиці `idempotency_keys` (та `Map` у прототипі). При збігу ключа і SHA-256 хешу запиту повертаємо збережену відповідь; при іншому тілі запиту — `422 Unprocessable Entity` (`IDEMPOTENCY_KEY_CONFLICT`).
3. **Збої БД, ретраї та логування SQL:**
   - *Рішення:* На старті виконується `SELECT now()`, при помилці — миттєвий вихід (`process.exit(1)`). Підтвердження бронювання виконується в транзакції з `SELECT ... FROM venues WHERE id = $1 FOR UPDATE`; при транзієнтних помилках `40001` / `40P01` репозиторій виконує до 2 ретраїв із backoff. Недоступність БД (`ECONNREFUSED`, `57P01`) обробляється глобальним `setErrorHandler` із поверненням `503 Service Unavailable`. Кожен SQL-запит і його результат логуються через `AsyncLocalStorage`-логер із `businessProcessId`.
4. **Артефакт захисту:**
   - *Рішення:* Звіт зберігається у корені як `DEFENSE-task2.md` із посиланням з `README.md`.
# Рев'ю реалізації БД та оновлення входу — Завдання 2

## Перевірені артефакти
- Коміти: `f1a1848`, `6852583`, `a815798` (`src/shared/db/postgres.ts`, `src/modules/bookings/bookings.repo.ts`, `README.md`).

## Знайдені розбіжності / крайові випадки та виправлення через вхід
1. **Гонка (race condition) паралельних запитів із новим `Idempotency-Key` (`bookings.repo.ts`):**
   - *Проблема:* `SELECT ... FROM idempotency_keys ... FOR UPDATE` не блокує неіснуючий рядок; при двох одночасних запитах із новим ключем другий `INSERT` падає з `23505 unique_violation` (500) замість повернення збереженої відповіді.
   - *Зміна входу:* У `spec.md` (§3, §4) зафіксовано конкурентно-безпечну вставку через `INSERT ... ON CONFLICT (idempotency_key, endpoint) DO NOTHING` із повторним читанням та звіркою `request_hash`.
2. **Невідповідність `spec.md` щодо `venue.is_active` та модульний `activeLogger` (`postgres.ts`):**
   - *Проблема:* Перевірка `if (!venue.is_active)` (`422 VENUE_INACTIVE`) є в коді `confirm`, але не була описана в `spec.md` §3; у `postgres.ts` посилання `activeLogger` на рівні модуля перезаписується при повторному створенні клієнта.
   - *Зміна входу:* Додано вимогу `is_active = true` у `spec.md` §3 та ізоляцію підписки логера `diagnostics_channel` при закритті пулу.
3. **Застарілий `README.md`:**
   - *Проблема:* У `README.md` залишився опис стану Завдання 1 без PostgreSQL (порт `5439`), міграцій та посилання на `DEFENSE-task2.md`.
   - *Зміна входу:* Уточнено вимоги до документації запуску та навігації по `DEFENSE*.md` для Завдання 2.
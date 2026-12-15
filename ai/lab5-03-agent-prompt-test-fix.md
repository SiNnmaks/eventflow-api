У поточній гілці `feat/lab5-perf-and-di` під час повного запуску `npm test` нестабільно падають 3 із 40 тестів (PostgreSQL integration/E2E), хоча окремо кожен suite проходить. У GitHub Actions CI (`ci.yml`) повний `npm test` є обов'язковим блокуючим чеком.

Завдання:
1. Запусти `npm test`, локалізуй точні 3 тести, які падають при послідовному запуску всіх сьютів.
2. Виправ причину нестабільності (перевір ізоляцію даних / `TRUNCATE ... RESTART IDENTITY CASCADE` перед тестами, колізії часових слотів або закриття з'єднань пулу між сьютами).
3. Переконайся, що `npm test` (усі 40/40 тестів) і `npm run check` проходять стабільно двічі поспіль.
4. Зафіксуй зміни комітом:
   `fix(tests): ensure deterministic database cleanup across full integration test suite`
   `Co-Authored-By: AI Coding Agent <agent@local>`
# Розгортання та запуск (Deployment & How to Run)

## 1. Вимоги до середовища
- Node.js >= 20 LTS
- npm >= 10

## 2. Локальний запуск
```bash
# 1. Встановлення залежностей (з урахуванням ignore-scripts=true у .npmrc)
npm ci

# 2. Активація git-хуків (обов'язково, оскільки ignore-scripts=true блокує lifecycle-скрипти)
npm run hooks:install

# 2. Підготовка змінних середовища
cp .env.example .env

# 3. Запуск у режимі розробки (hot-reload)
npm run dev
## 4. Режими запуску (Прототип vs PostgreSQL)
- **Режим прототипу (in-memory, без БД):** `STORAGE_MODE=memory npm run dev`
- **Режим PostgreSQL (ізольований порт 5439):**
  ```bash
  docker compose up -d
  STORAGE_MODE=postgres DATABASE_URL=postgres://eventflow:eventflow@localhost:5439/eventflow npm run dev
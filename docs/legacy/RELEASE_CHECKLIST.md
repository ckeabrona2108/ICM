# Запуск и выпуск

Локальная проверка использует изолированную PostgreSQL из `scripts/test-db/social-test-db.mjs`. Адрес обязательной проверки — тестовый loopback, а не локальный туннель к рабочей базе.

```bash
SOCIAL_TEST_DB_INSTANCE=legacy SOCIAL_TEST_DB_PORT=55444 node scripts/test-db/social-test-db.mjs run -- npx prisma migrate deploy
SOCIAL_TEST_DB_INSTANCE=legacy SOCIAL_TEST_DB_PORT=55444 node scripts/test-db/social-test-db.mjs run -- env NODE_ENV=development LEGACY_ENABLED=1 DISABLE_IN_APP_CRON=1 NEXTAUTH_URL=http://localhost:3343 ./node_modules/.bin/next dev --hostname 127.0.0.1 --port 3343
```

В рабочей среде сначала примените миграции с флагом `LEGACY_ENABLED=0`, проверьте готовность источников и выполните согласованный dry run. Включение, массовое начисление и проверка доставки Telegram выполняются отдельно после согласия владельца проекта.

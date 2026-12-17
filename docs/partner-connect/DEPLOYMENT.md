# Безопасное развёртывание

Ничего не включается само: без флагов и ключа каналы показывают «В разработке».

1. Резервная копия базы. Миграции только добавляют таблицы и колонки:
   `20261215110000_connect_channels`, `20261215111000_connect_core`, `20261215113000_connect_release`, `20261215130000_connect_managed_bots`, `20261215140000_connect_studio_release` (и `20261215120000_legacy_core` из Legacy). `npx prisma migrate deploy`.
2. Обновить Cloudflare relay: `cd scripts/telegram-relay && npx wrangler@3 deploy` (новые пути `/connect/…`, `/connect-hook/…`, `/connect-manager`).
3. Переменные на сервере (см. `.env.example`):
   - `PARTNER_CONNECT_KEY` — `openssl rand -base64 32`. Хранить в резервной копии: без него сохранённые токены не расшифровать.
   - `PARTNER_CONNECT_ORIGIN=https://icecreammusic.net`
   - `PARTNER_CONNECT_TELEGRAM_HOOK_BASE=https://icm-telegram-relay.icecreammusic.workers.dev/connect-hook`
   - `TELEGRAM_API_BASE` и `TELEGRAM_RELAY_SECRET` уже есть.
   - для «Создать бота студии»: `PARTNER_CONNECT_MANAGER_BOT`, `PARTNER_CONNECT_MANAGER_TOKEN`, `PARTNER_CONNECT_MANAGER_SECRET`, затем `node scripts/connect-manager-webhook.mjs`.
4. Сначала `PARTNER_CONNECT_TELEGRAM_ENABLED=true`. VK включать после проверки доступа сервера к `api.vk.ru` (VK_SETUP.md).
5. Пробный партнёр: создать бота, написать ему с другого аккаунта, ответить из кабинета, оставить заявку на витрине и перейти по ссылке, отправить файл больше 20 МБ, отключить канал.
6. Откат: выключить флаги. Таблицы и история остаются, витрины работают как раньше.

Автоматический production deploy не выполнялся.

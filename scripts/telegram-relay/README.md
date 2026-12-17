# Telegram relay

The production server cannot reach `api.telegram.org`, so admin notifications
(support tickets, signed contracts, releases on moderation) go through this
Cloudflare Worker instead.

## Deploy

```bash
cd scripts/telegram-relay
npx wrangler@3 login
npx wrangler@3 deploy
openssl rand -hex 32            # the relay secret
npx wrangler@3 secret put RELAY_SECRET
```

`deploy` prints the Worker URL, e.g. `https://icm-telegram-relay.<account>.workers.dev`.

## Point the app at it

Set on the server and restart the app:

```
TELEGRAM_API_BASE="https://icm-telegram-relay.<account>.workers.dev"
TELEGRAM_RELAY_SECRET="<the same secret>"
```

Then, signed in as admin, call `POST /api/admin/support/telegram/test`: a test
message should arrive in the admin group.

Leave `TELEGRAM_API_BASE` empty to send straight to `api.telegram.org`.

## VK community messages

The same Worker also forwards `POST /method/messages.send` and
`/method/messages.isMessagesFromGroupAllowed` to `api.vk.ru`. Use it only if
`GET /api/admin/vk/test` shows that the server cannot reach VK:

```
VK_API_BASE="https://icm-telegram-relay.<account>.workers.dev"
VK_RELAY_SECRET="<the same relay secret>"
```

## Cabinet bot webhook (Telegram → server)

If Telegram cannot reach the server directly, point the cabinet bot's webhook at the Worker:

```bash
npx wrangler@3 secret put APP_BOT_WEBHOOK_URL   # https://www.icecreammusic.net/api/telegram/app-bot
npx wrangler@3 deploy
```

then run `scripts/telegram-app-bot-setup.mjs --webhook https://icm-telegram-relay.<account>.workers.dev/tg-app-webhook`.
The Worker passes the body and Telegram's secret header through; the server checks the secret.

## Cabinet bot: photos, buttons and files

The cabinet bot also sends `sendPhoto` (release accepted), `answerCallbackQuery` (stops the button
spinner) and reads files the artist sends it for the cover check: `POST getFile`, then
`GET /file/bot<token>/<path>` with the same `X-Relay-Secret`. Redeploy the Worker after pulling.

## Bot pictures (Telegram → relay → site)

Telegram cannot fetch pictures from the server either, so the /start banner is served as
`GET /brand/<name>.jpg|png|webp` from the site's `/brand/` folder (origin of `APP_BOT_WEBHOOK_URL`).

## Partner Connect (partners' own bots)

The Worker also carries Partner Connect, both ways:

- server → Telegram: `POST /connect/bot<token>/<method>` for getMe, getWebhookInfo,
  setWebhook, deleteWebhook, sendMessage, sendDocument, answerCallbackQuery, getFile,
  getManagedBotToken, setMyProfilePhoto, setMyDescription, setMyShortDescription (bot avatar and texts), and `GET /connect/file/bot<token>/<path>` (files up to 20 MB),
  with the same `X-Relay-Secret`. The app uses them when `TELEGRAM_API_BASE` is set.
- Telegram → server: `POST /connect-hook/<channel id>` and `POST /connect-manager` are
  forwarded with Telegram's secret header to `/api/connect/hook/<id>` and
  `/api/connect/manager` on `CONNECT_ORIGIN` (defaults to the origin of `APP_BOT_WEBHOOK_URL`).

Set on the server: `PARTNER_CONNECT_TELEGRAM_HOOK_BASE="https://icm-telegram-relay.<account>.workers.dev/connect-hook"`.
Redeploy the Worker (`npx wrangler@3 deploy`) before turning Partner Connect on.

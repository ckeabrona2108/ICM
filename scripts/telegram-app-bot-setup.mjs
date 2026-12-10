#!/usr/bin/env node
// One-time setup of the cabinet bot (Telegram Mini App). Run from a machine that can reach
// api.telegram.org (not the production server):
//
//   TELEGRAM_APP_BOT_TOKEN=123:abc TELEGRAM_APP_WEBHOOK_SECRET=<same as on the server> \
//   node scripts/telegram-app-bot-setup.mjs \
//     --webhook https://www.icecreammusic.net/api/telegram/app-bot \
//     --app https://www.icecreammusic.net
//
// --webhook may point at the Cloudflare relay instead (…workers.dev/tg-app-webhook) when Telegram
// cannot reach the server directly; see scripts/telegram-relay/README.md.
// --info only prints getMe and getWebhookInfo.

import { createHmac } from "node:crypto";

const args = process.argv.slice(2);
const arg = (name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};

const token = process.env.TELEGRAM_APP_BOT_TOKEN?.trim();
if (!token || !/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
  console.error("Set TELEGRAM_APP_BOT_TOKEN");
  process.exit(1);
}

async function call(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {})
  });
  const data = await response.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
}

const me = await call("getMe");
console.log(`Bot: @${me.username} (${me.id})`);
console.log(
  me.supports_inline_queries
    ? "Inline mode: on (the menu shows «Поделиться релизом»)"
    : "Inline mode: off — turn it on in @BotFather → /setinline to share smart links from any chat"
);

if (args.includes("--info")) {
  console.log(await call("getWebhookInfo"));
  process.exit(0);
}

const webhook = arg("webhook");
const app = (arg("app") ?? "https://www.icecreammusic.net").replace(/\/+$/, "");
// Same rule as the server: without TELEGRAM_APP_WEBHOOK_SECRET the secret is derived from the token.
const secret =
  process.env.TELEGRAM_APP_WEBHOOK_SECRET?.trim() ||
  createHmac("sha256", token).update("icm-cabinet-bot-webhook").digest("hex");
if (!webhook || !secret || !/^[A-Za-z0-9_-]{16,256}$/.test(secret)) {
  console.error("Need --webhook <url> and TELEGRAM_APP_WEBHOOK_SECRET (16+ chars: letters, digits, _ or -)");
  process.exit(1);
}

await call("setWebhook", {
  url: webhook,
  secret_token: secret,
  allowed_updates: ["message", "callback_query", "inline_query"],
  drop_pending_updates: true
});
console.log(`Webhook → ${webhook}`);

await call("setMyCommands", {
  commands: [
    { command: "start", description: "Меню" },
    { command: "new", description: "Выпустить релиз" },
    { command: "releases", description: "Статусы релизов" },
    { command: "balance", description: "Баланс" },
    { command: "links", description: "Смарт-линки" },
    { command: "support", description: "Написать в поддержку" },
    { command: "news", description: "Новости ICECREAMMUSIC" }
  ]
});

await call("setChatMenuButton", {
  menu_button: { type: "web_app", text: "Кабинет", web_app: { url: `${app}/tg` } }
});
console.log(`Menu button → ${app}/tg`);

await call("setMyShortDescription", {
  short_description: "Дистрибуция музыки на 150+ площадок прямо из Telegram."
});
await call("setMyDescription", {
  description:
    "ICECREAMMUSIC — выпускайте треки на 150+ площадок, следите за модерацией, забирайте смарт-линки и отчёты прямо в Telegram."
});
console.log("Commands and descriptions set. Done.");

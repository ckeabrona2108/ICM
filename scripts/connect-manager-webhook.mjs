#!/usr/bin/env node
// Points the Partner Connect manager bot («Создать бота студии») at the site, once, after
// Bot Management Mode is on in @BotFather. Run inside the app container, which has the env:
//   node scripts/connect-manager-webhook.mjs
// Uses the relay (TELEGRAM_API_BASE + /connect) when set, as the app does. Prints no token.
const token = process.env.PARTNER_CONNECT_MANAGER_TOKEN;
const secret = process.env.PARTNER_CONNECT_MANAGER_SECRET;
const hookBase = process.env.PARTNER_CONNECT_TELEGRAM_HOOK_BASE?.replace(/\/+$/, "");
const origin = process.env.PARTNER_CONNECT_ORIGIN?.replace(/\/+$/, "");
if (!token || !secret || !(hookBase || origin)) {
  console.error("Set PARTNER_CONNECT_MANAGER_TOKEN, PARTNER_CONNECT_MANAGER_SECRET and PARTNER_CONNECT_ORIGIN first.");
  process.exit(1);
}
// The relay forwards /connect-manager next to /connect-hook/<id>.
const url = hookBase ? hookBase.replace(/\/connect-hook$/, "") + "/connect-manager" : origin + "/api/connect/manager";
const relay = process.env.TELEGRAM_API_BASE?.replace(/\/+$/, "");
const base = relay ? relay + "/connect" : "https://api.telegram.org";
const call = async (method, args = {}) => {
  const response = await fetch(`${base}/bot${token}/${method}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      ...(relay ? { "X-Relay-Secret": process.env.TELEGRAM_RELAY_SECRET ?? "" } : {})
    },
    body: new URLSearchParams(args)
  });
  return response.json();
};
const me = await call("getMe");
if (!me.ok) { console.error("getMe failed:", me.description); process.exit(1); }
console.log(`Bot @${me.result.username}, can_manage_bots: ${me.result.can_manage_bots === true}`);
if (me.result.can_manage_bots !== true) console.log("Turn on Bot Management Mode in @BotFather (t.me/BotFather?startapp) first.");
const set = await call("setWebhook", { url, secret_token: secret, allowed_updates: '["message","managed_bot"]' });
console.log(set.ok ? `Webhook set: ${url}` : `setWebhook failed: ${set.description}`);

// Cloudflare Worker that forwards admin notifications to the Telegram Bot API and, if the
// production server cannot reach VK either, artist notifications to the VK API.
// The production server cannot reach api.telegram.org, but it can reach Cloudflare.
// Also forwards the cabinet bot's webhook from Telegram to the server (/tg-app-webhook).
// Only POST /bot<token>/sendMessage|sendPhoto|answerCallbackQuery|getFile, GET /file/bot<token>/<path>
// (files sent to the cabinet bot) and the two VK community message methods are forwarded,
// and only with the right X-Relay-Secret.

const TELEGRAM_API_BASE = "https://api.telegram.org";
const VK_API_BASE = "https://api.vk.ru";
const ALLOWED_PATH = /^\/bot\d+:[A-Za-z0-9_-]+\/(sendMessage|sendPhoto|answerCallbackQuery|getFile)$/;
// Downloads of files the artist sent to the cabinet bot (cover check), GET only, same secret.
const FILE_PATH = /^\/file\/bot\d+:[A-Za-z0-9_-]+\/[A-Za-z0-9_\-./]+$/;
const VK_ALLOWED_PATH = /^\/method\/messages\.(send|isMessagesFromGroupAllowed)$/;
// Telegram → server: the cabinet bot's webhook, for when Telegram cannot reach the server
// directly. Forwarded as is to APP_BOT_WEBHOOK_URL; the server checks Telegram's secret header.
const APP_WEBHOOK_PATH = "/tg-app-webhook";
// Server → Telegram pictures: Telegram cannot fetch them from the server either, so the bot's
// welcome banner is passed through from the site's /brand/ folder (pictures only, GET only).
const BRAND_PATH = /^\/brand\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/;

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === APP_WEBHOOK_PATH) {
      if (!env.APP_BOT_WEBHOOK_URL) return new Response("Not found", { status: 404 });
      const upstream = await fetch(env.APP_BOT_WEBHOOK_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": request.headers.get("X-Telegram-Bot-Api-Secret-Token") || ""
        },
        body: await request.text()
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json" }
      });
    }
    if (request.method === "GET" && BRAND_PATH.test(url.pathname) && env.APP_BOT_WEBHOOK_URL) {
      const upstream = await fetch(new URL(url.pathname, env.APP_BOT_WEBHOOK_URL).toString());
      if (!upstream.ok || !(upstream.headers.get("Content-Type") || "").startsWith("image/")) {
        return new Response("Not found", { status: 404 });
      }
      return new Response(upstream.body, {
        status: 200,
        headers: { "Content-Type": upstream.headers.get("Content-Type"), "Cache-Control": "public, max-age=86400" }
      });
    }
    if (request.method === "GET" && FILE_PATH.test(url.pathname) && !url.pathname.includes("..")) {
      if (!env.RELAY_SECRET || !timingSafeEqual(request.headers.get("X-Relay-Secret"), env.RELAY_SECRET)) {
        return new Response("Forbidden", { status: 403 });
      }
      const file = await fetch(`${TELEGRAM_API_BASE}${url.pathname}`);
      return new Response(file.body, {
        status: file.status,
        headers: { "Content-Type": file.headers.get("Content-Type") || "application/octet-stream" }
      });
    }
    const isVk = VK_ALLOWED_PATH.test(url.pathname);
    if (request.method !== "POST" || (!isVk && !ALLOWED_PATH.test(url.pathname))) {
      return new Response("Not found", { status: 404 });
    }
    if (!env.RELAY_SECRET || !timingSafeEqual(request.headers.get("X-Relay-Secret"), env.RELAY_SECRET)) {
      return new Response("Forbidden", { status: 403 });
    }

    const upstream = await fetch(`${isVk ? VK_API_BASE : TELEGRAM_API_BASE}${url.pathname}`, {
      method: "POST",
      headers: { "Content-Type": isVk ? "application/x-www-form-urlencoded" : "application/json" },
      body: await request.text()
    });

    return new Response(upstream.body, {
      status: upstream.status,
      headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json" }
    });
  }
};

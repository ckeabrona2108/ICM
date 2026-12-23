// Cloudflare Worker that forwards admin notifications to the Telegram Bot API and, if the
// production server cannot reach VK either, artist notifications to the VK API.
// The production server cannot reach api.telegram.org, but it can reach Cloudflare.
// Also forwards the cabinet bot's webhook from Telegram to the server (/tg-app-webhook) and the
// webhooks of white-label platforms' own bots (/label-hook/<partnerId>).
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

// Partner Connect (partners' own bots). Server → Telegram: the methods the cabinet needs, body and
// Content-Type passed through unchanged (form data, multipart documents); files sent to those bots.
const CONNECT_PATH = /^\/connect\/bot\d+:[A-Za-z0-9_-]+\/(getMe|getWebhookInfo|setWebhook|deleteWebhook|sendMessage|sendDocument|answerCallbackQuery|getFile|getManagedBotToken|setMyProfilePhoto|setMyDescription|setMyShortDescription|setMyCommands)$/;
const CONNECT_FILE_PATH = /^\/connect\/file\/bot\d+:[A-Za-z0-9_-]+\/[A-Za-z0-9_\-./]+$/;
// Telegram → server: partner bots' updates and the manager bot's. Telegram's secret header is
// forwarded and checked by the server, so no relay secret is needed here.
const CONNECT_HOOK_PATH = /^\/connect-hook\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CONNECT_MANAGER_PATH = "/connect-manager";
// Telegram → server: updates of a white-label platform's own bot (/start code, /stop). Same idea:
// Telegram's secret header goes along and the server checks it.
const LABEL_HOOK_PATH = /^\/label-hook\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function connectOrigin(env) {
  const source = env.CONNECT_ORIGIN || env.APP_BOT_WEBHOOK_URL;
  return source ? new URL(source).origin : null;
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "POST" && (CONNECT_HOOK_PATH.test(url.pathname) || url.pathname === CONNECT_MANAGER_PATH)) {
      const origin = connectOrigin(env);
      if (!origin) return new Response("Not found", { status: 404 });
      const target = url.pathname === CONNECT_MANAGER_PATH
        ? `${origin}/api/connect/manager`
        : `${origin}/api/connect/hook/${url.pathname.slice("/connect-hook/".length)}`;
      const upstream = await fetch(target, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": request.headers.get("X-Telegram-Bot-Api-Secret-Token") || ""
        },
        body: await request.text()
      });
      return new Response(upstream.body, { status: upstream.status });
    }
    if (request.method === "POST" && LABEL_HOOK_PATH.test(url.pathname)) {
      const origin = connectOrigin(env);
      if (!origin) return new Response("Not found", { status: 404 });
      const upstream = await fetch(`${origin}/api/telegram/label/${url.pathname.slice("/label-hook/".length)}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": request.headers.get("X-Telegram-Bot-Api-Secret-Token") || ""
        },
        body: await request.text()
      });
      // The body may be a reply (sendMessage) for Telegram to run, so it keeps its JSON type.
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json" }
      });
    }
    if (url.pathname.startsWith("/connect/")) {
      if (!env.RELAY_SECRET || !timingSafeEqual(request.headers.get("X-Relay-Secret"), env.RELAY_SECRET)) {
        return new Response("Forbidden", { status: 403 });
      }
      if (request.method === "GET" && CONNECT_FILE_PATH.test(url.pathname) && !url.pathname.includes("..")) {
        const file = await fetch(`${TELEGRAM_API_BASE}${url.pathname.slice("/connect".length)}`);
        return new Response(file.body, {
          status: file.status,
          headers: {
            "Content-Type": file.headers.get("Content-Type") || "application/octet-stream",
            ...(file.headers.get("Content-Length") ? { "Content-Length": file.headers.get("Content-Length") } : {})
          }
        });
      }
      if (request.method !== "POST" || !CONNECT_PATH.test(url.pathname)) return new Response("Not found", { status: 404 });
      const upstream = await fetch(`${TELEGRAM_API_BASE}${url.pathname.slice("/connect".length)}`, {
        method: "POST",
        headers: { "Content-Type": request.headers.get("Content-Type") || "application/x-www-form-urlencoded" },
        body: request.body
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json" }
      });
    }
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

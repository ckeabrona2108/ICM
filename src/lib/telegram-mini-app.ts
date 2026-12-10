import { createHmac, timingSafeEqual } from "node:crypto";

import { readOAuthEnv } from "@/lib/oauth-login";

// The cabinet inside Telegram (Mini App) and its bot: the main artist bot (TELEGRAM_LOGIN_BOT_*), or a
// separate one from TELEGRAM_APP_BOT_TOKEN / TELEGRAM_APP_BOT_USERNAME (the local demo bot). The
// Telegram user id is the same in every bot, so the Mini App signs in to the cabinet already linked to
// that Telegram account (oauth_accounts provider "telegram").
//
// Telegram passes the Mini App "initData" signed with the bot token: secret = HMAC-SHA-256 of the
// token keyed by "WebAppData", hash = HMAC-SHA-256 of the sorted "key=value" lines keyed by the
// secret. The check is local, so the production server never has to reach Telegram.

/** initData lives as long as the Mini App stays open; a day covers a long session. */
export const TELEGRAM_INIT_DATA_MAX_AGE_SECONDS = 24 * 60 * 60;

export interface TelegramAppBotConfig {
  botToken: string;
  botUsername: string;
  webhookSecret: string | null;
}

/** The webhook secret when none is set: derived from the token, the setup script computes the same. */
export function deriveAppBotWebhookSecret(botToken: string): string {
  return createHmac("sha256", botToken).update("icm-cabinet-bot-webhook").digest("hex");
}

export function getTelegramAppBotConfig(): TelegramAppBotConfig | null {
  const separate = readOAuthEnv("TELEGRAM_APP_BOT_TOKEN");
  // Only the artists' login bot, never the admin bot behind TELEGRAM_BOT_TOKEN.
  const botToken = separate || readOAuthEnv("TELEGRAM_LOGIN_BOT_TOKEN");
  const botUsername = (separate ? readOAuthEnv("TELEGRAM_APP_BOT_USERNAME") : readOAuthEnv("TELEGRAM_LOGIN_BOT_USERNAME")).replace(
    /^@/u,
    ""
  );
  if (!/^\d+:[A-Za-z0-9_-]+$/u.test(botToken) || !/^[A-Za-z0-9_]{5,64}$/u.test(botUsername)) return null;
  const webhookSecret = readOAuthEnv("TELEGRAM_APP_WEBHOOK_SECRET");
  return {
    botToken,
    botUsername,
    webhookSecret: /^[A-Za-z0-9_-]{16,256}$/u.test(webhookSecret) ? webhookSecret : deriveAppBotWebhookSecret(botToken)
  };
}

export type TelegramInitDataCheck =
  | { ok: true; telegramUserId: string; name: string; username: string | null; startParam: string | null }
  | { ok: false; reason: "malformed" | "bad_hash" | "expired" };

export function buildInitDataCheckString(params: URLSearchParams): string {
  return [...params.entries()]
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
}

export function signInitData(params: URLSearchParams, botToken: string): string {
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  return createHmac("sha256", secret).update(buildInitDataCheckString(params)).digest("hex");
}

export function verifyTelegramInitData(
  initData: unknown,
  botToken: string,
  now: Date = new Date()
): TelegramInitDataCheck {
  if (typeof initData !== "string" || initData.length === 0 || initData.length > 8_192) {
    return { ok: false, reason: "malformed" };
  }
  const params = new URLSearchParams(initData);
  const hash = params.get("hash") ?? "";
  const authDate = params.get("auth_date") ?? "";
  if (!/^[0-9a-f]{64}$/u.test(hash) || !/^\d{1,12}$/u.test(authDate)) return { ok: false, reason: "malformed" };

  const expected = Buffer.from(signInitData(params, botToken), "hex");
  const actual = Buffer.from(hash, "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { ok: false, reason: "bad_hash" };

  const ageSeconds = Math.floor(now.getTime() / 1000) - Number(authDate);
  if (ageSeconds > TELEGRAM_INIT_DATA_MAX_AGE_SECONDS || ageSeconds < -300) return { ok: false, reason: "expired" };

  let user: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(params.get("user") ?? "");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, reason: "malformed" };
    user = parsed as Record<string, unknown>;
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const id = typeof user.id === "number" && Number.isSafeInteger(user.id) ? String(user.id) : "";
  if (!/^\d{1,20}$/u.test(id)) return { ok: false, reason: "malformed" };
  const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 128) : "");
  const username = text(user.username) || null;
  const name = [text(user.first_name), text(user.last_name)].filter(Boolean).join(" ") || username || "";
  return { ok: true, telegramUserId: id, name, username, startParam: params.get("start_param") };
}

export { MINI_APP_DESTINATIONS, resolveMiniAppDestination, type MiniAppDestination } from "@/lib/telegram-mini-app-destinations";

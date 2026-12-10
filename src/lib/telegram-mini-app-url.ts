import { readOAuthEnv } from "@/lib/oauth-login";
import { SITE_URL } from "@/lib/site-metadata";
import type { MiniAppDestination } from "@/lib/telegram-mini-app-destinations";

/**
 * The Mini App opens on www: pages on the bare domain are redirected there by the middleware, and
 * one hop less keeps Telegram's launch data in the address. TELEGRAM_APP_BASE_URL overrides it.
 */
export function getMiniAppBaseUrl(): string {
  const override = readOAuthEnv("TELEGRAM_APP_BASE_URL").replace(/\/+$/u, "");
  if (override) return override;
  try {
    const url = new URL(SITE_URL);
    if (url.hostname === "icecreammusic.net") url.hostname = "www.icecreammusic.net";
    return url.origin;
  } catch {
    return SITE_URL;
  }
}

export function buildMiniAppUrl(to: MiniAppDestination | string): string {
  return `${getMiniAppBaseUrl()}/tg?to=${encodeURIComponent(to)}`;
}

import type { Prisma, PrismaClient } from "@prisma/client";

import { getAnalyticsOverview, listAnalyticsReleases } from "@/lib/analytics-query-service";
import { readNotificationSettings } from "@/lib/notification-settings";
import { readOAuthEnv } from "@/lib/oauth-login";
import { mondayOf } from "@/lib/partner-digest";
import { getTelegramAppBotConfig } from "@/lib/telegram-mini-app";
import { buildMiniAppUrl } from "@/lib/telegram-mini-app-url";

/**
 * Monday summary in the cabinet bot: streams over the last 7 days, the change and the best track.
 * Streams only, never money. Sent to artists linked to Telegram who had any streams; each once a week,
 * remembered in platform_settings across restarts. Artists who never started the bot answer 403.
 */

const DIGEST_KEY = "tg_app_bot_weekly_digest";
const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
const PAUSE_MS = 60;

export interface AppBotDigestData {
  streams: number;
  changePercent: number | null;
  top: { title: string; artist: string; streams: number } | null;
}

function escapeHtml(value: string): string {
  return value.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
}

const formatNumber = (value: number) => new Intl.NumberFormat("ru-RU").format(Math.round(value));

export function buildAppBotDigestText(data: AppBotDigestData): string {
  const change =
    data.changePercent === null
      ? ""
      : data.changePercent >= 0
        ? ` (📈 +${Math.round(data.changePercent)}%)`
        : ` (📉 ${Math.round(data.changePercent)}%)`;
  const lines = ["<b>🎧 Ваша неделя в цифрах</b>", "", `Прослушиваний за 7 дней: <b>${formatNumber(data.streams)}</b>${change}`];
  if (data.top) {
    const name = data.top.artist ? `${data.top.artist} — ${data.top.title}` : data.top.title;
    lines.push(`Лучший трек: <b>${escapeHtml(name)}</b> — ${formatNumber(data.top.streams)}`);
  }
  lines.push("", "Площадки присылают статистику с задержкой, цифры за последние дни могут дополниться.");
  return lines.join("\n");
}

async function loadDigest(db: PrismaClient, userId: string): Promise<AppBotDigestData | null> {
  const [releases, overview] = await Promise.all([
    listAnalyticsReleases(db, { user_id: userId, days: 7 }).catch(() => []),
    getAnalyticsOverview(db, { user_id: userId, days: 7 }).catch(() => null)
  ]);
  const streams = overview?.totalStreams ?? releases.reduce((sum, item) => sum + item.streams, 0);
  if (streams <= 0) return null;
  const best = [...releases].sort((a, b) => b.streams - a.streams)[0];
  return {
    streams,
    changePercent: overview?.streamsChangePercent ?? null,
    top: best && best.streams > 0 ? { title: best.title, artist: best.artist, streams: best.streams } : null
  };
}

export async function runAppBotWeeklyDigest(db: PrismaClient, now: Date = new Date()) {
  const config = getTelegramAppBotConfig();
  if (!config) return { skipped: "no bot" as const, sent: 0 };
  const msk = new Date(now.getTime() + MSK_OFFSET_MS);
  if (msk.getUTCDay() !== 1) return { skipped: "not monday" as const, sent: 0 };
  const week = mondayOf(now);
  const row = await db.platform_settings.findUnique({ where: { key: DIGEST_KEY }, select: { value_json: true } }).catch(() => null);
  const stored = (row?.value_json ?? {}) as { week?: string; done?: string[] };
  const done = new Set(stored.week === week ? stored.done ?? [] : []);

  const apiBase = (readOAuthEnv("TELEGRAM_API_BASE") || "https://api.telegram.org").replace(/\/+$/u, "");
  const relaySecret = readOAuthEnv("TELEGRAM_RELAY_SECRET");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (relaySecret) headers["X-Relay-Secret"] = relaySecret;

  const links = await db.oauth_accounts.findMany({ where: { provider: "telegram" }, select: { user_id: true, provider_account_id: true } });
  let sent = 0;
  for (const link of links) {
    if (done.has(link.user_id)) continue;
    done.add(link.user_id);
    try {
      const settings = await readNotificationSettings(db, link.user_id).catch(() => ({ telegram: true }));
      if (settings.telegram === false) continue;
      const data = await loadDigest(db, link.user_id);
      if (!data) continue;
      const response = await fetch(`${apiBase}/bot${config.botToken}/sendMessage`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          chat_id: link.provider_account_id,
          text: buildAppBotDigestText(data),
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: [[{ text: "📊 Подробная аналитика", web_app: { url: buildMiniAppUrl("/dashboard/statistics") } }]] }
        }),
        signal: AbortSignal.timeout(8_000)
      });
      if (response.ok) sent += 1;
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    } catch (error) {
      console.error("[tg-app-digest] failed for", link.user_id, error);
    }
  }
  const value = { week, done: [...done] } as Prisma.InputJsonValue;
  await db.platform_settings.upsert({
    where: { key: DIGEST_KEY },
    create: { id: globalThis.crypto.randomUUID(), key: DIGEST_KEY, value_json: value },
    update: { value_json: value }
  });
  return { week, sent };
}

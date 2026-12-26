import { getPartnerPlatformMember } from "@/lib/partner-platform";
import type { PrismaClient } from "@prisma/client";

import { summarizeCabinetRelease } from "@/lib/cabinet-release-server";
import { readOAuthEnv } from "@/lib/oauth-login";
import { getBaseUrl } from "@/lib/smart-link-service";
import { buildMiniAppUrl, getMiniAppBaseUrl } from "@/lib/telegram-mini-app-url";
import { celebrateDestination } from "@/lib/telegram-mini-app-destinations";
import { getTelegramAppBotConfig } from "@/lib/telegram-mini-app";
import { getTelegramSendConfig } from "@/lib/telegram-notification-channel";

// Messages the cabinet bot sends on its own (not as a webhook reply). On production they go
// through the relay (TELEGRAM_API_BASE), which must allow sendPhoto. The bot can only write to
// artists who started it; a 403 then is expected and ignored.

const REQUEST_TIMEOUT_MS = 8_000;

function escapeHtml(value: string): string {
  return value.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
}

export function buildReleaseApprovedCaption(title: string, artist: string): string {
  const name = artist ? `${artist} — ${title}` : title;
  // One template on purpose: the production minifier folds ["🎉 …", `${x}`].join() into a template
  // with the emoji escaped twice, and artists got "\\uD83C\\uDF89" instead of the picture.
  return `🎉 <b>Релиз принят!</b>

<b>${escapeHtml(name)}</b> прошёл модерацию и отправляется на площадки.

Нажмите «Отпраздновать» — там смарт-линк, чтобы сразу поделиться со слушателями.`;
}

function absoluteUrl(url: string | null): string | null {
  if (!url) return null;
  if (/^https?:\/\//u.test(url)) return url;
  return url.startsWith("/") ? `${getMiniAppBaseUrl()}${url}` : null;
}

async function callBot(method: string, body: Record<string, unknown>, botToken: string): Promise<{ ok: boolean; status: number }> {
  const apiBase = (readOAuthEnv("TELEGRAM_API_BASE") || "https://api.telegram.org").replace(/\/+$/u, "");
  const relaySecret = readOAuthEnv("TELEGRAM_RELAY_SECRET");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (relaySecret) headers["X-Relay-Secret"] = relaySecret;
  const response = await fetch(`${apiBase}/bot${botToken}/${method}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  return { ok: response.ok, status: response.status };
}

/** "Релиз принят" with the cover and a button to the confetti screen. Never throws. */
export async function notifyAppBotReleaseApproved(
  prisma: PrismaClient,
  release: { id: string; userId: string }
): Promise<"sent" | "skipped" | "failed"> {
  const config = getTelegramAppBotConfig();
  if (!config) return "skipped";
  // Artists of a label platform do not hear from our bot.
  if (await getPartnerPlatformMember(prisma, release.userId).catch(() => null)) return "skipped";
  try {
    const [link, row] = await Promise.all([
      prisma.oauth_accounts.findUnique({
        where: { user_id_provider: { user_id: release.userId, provider: "telegram" } },
        select: { provider_account_id: true }
      }),
      prisma.release.findUnique({
        where: { id: release.id },
        select: {
          id: true,
          title: true,
          upc: true,
          status: true,
          confirmed: true,
          preview: true,
          performer: true,
          roles: true,
          promo_links: { select: { shortName: true }, take: 1 }
        }
      })
    ]);
    if (!link || !row) return "skipped";

    const summary = summarizeCabinetRelease(row);
    const caption = buildReleaseApprovedCaption(summary.title, summary.artist);
    const shortName = row.promo_links[0]?.shortName;
    const keyboard: Array<Array<{ text: string; web_app?: { url: string }; url?: string }>> = [
      [{ text: "🎉 Отпраздновать", web_app: { url: buildMiniAppUrl(celebrateDestination(row.id)) } }]
    ];
    if (shortName) keyboard.push([{ text: "🔗 Открыть смарт-линк", url: `${getBaseUrl()}/l/${encodeURIComponent(shortName)}` }]);
    const base = { chat_id: link.provider_account_id, parse_mode: "HTML", reply_markup: { inline_keyboard: keyboard } };

    const cover = absoluteUrl(summary.coverUrl);
    if (cover) {
      const photo = await callBot("sendPhoto", { ...base, photo: cover, caption }, config.botToken);
      if (photo.ok) return "sent";
      if (photo.status === 403) return "skipped";
      // Telegram could not fetch the cover: the text alone still celebrates.
    }
    const text = await callBot("sendMessage", { ...base, text: caption }, config.botToken);
    return text.ok ? "sent" : text.status === 403 ? "skipped" : "failed";
  } catch (error) {
    console.error("[telegram-app-bot] release approved message failed", { releaseId: release.id, error });
    return "failed";
  }
}

const KIND_ICON: Array<[string, string]> = [
  ["support_", "💬"],
  ["release_", "📀"],
  ["payout_", "💸"],
  ["report_", "📊"],
  ["account_", "👤"]
];
const PARTNER_KIND_ICON = new Map([
  ["partner_request_confirmed", "💬"],
  ["partner_showcase_review", "📋"],
  ["partner_project_update", "🎚"]
]);

/** Cabinet events the cabinet bot repeats. "Release accepted" has its own photo message. */
export function isAppBotNotificationKind(kind: string): boolean {
  if (kind === "release_approved") return false;
  return PARTNER_KIND_ICON.has(kind) || KIND_ICON.some(([prefix]) => kind.startsWith(prefix));
}

/** A notification link as a cabinet path the Mini App may open, or null for outside links. */
export function cabinetPathOf(href: string, siteOrigin: string): string | null {
  let path = href;
  if (/^https?:\/\//iu.test(href)) {
    try {
      const url = new URL(href);
      if (url.origin !== new URL(siteOrigin).origin && !url.hostname.endsWith("icecreammusic.net")) return null;
      path = `${url.pathname}${url.search}`;
    } catch {
      return null;
    }
  }
  return path.startsWith("/dashboard") ? path : null;
}

export interface AppBotNotificationEvent {
  kind: string;
  title: string;
  message: string;
  href: string;
  vkMessage?: string;
}

/**
 * Text and buttons of a cabinet event in the bot. A support reply carries an "Открыть переписку" link
 * with the ticket id in the text: replying to the message continues that ticket.
 */
export function buildAppBotNotification(event: AppBotNotificationEvent, siteOrigin: string) {
  const icon = PARTNER_KIND_ICON.get(event.kind) ??
    KIND_ICON.find(([prefix]) => event.kind.startsWith(prefix))?.[1] ?? "🔔";
  const path = cabinetPathOf(event.href, siteOrigin);
  const body = escapeHtml((event.vkMessage ?? event.message).trim());
  const lines = [`${icon} <b>${escapeHtml(event.title.trim())}</b>`];
  if (body) lines.push("", body);
  if (event.kind === "support_reply") {
    const link = `${siteOrigin.replace(/\/+$/u, "")}${path ?? "/dashboard/support"}`;
    lines.push("", `<i>Ответьте на это сообщение, чтобы продолжить переписку.</i> <a href="${escapeHtml(link)}">Открыть переписку</a>`);
  }
  const button = path
    ? { text: event.kind === "support_reply" ? "📂 Вся переписка" : "Открыть в кабинете", web_app: { url: buildMiniAppUrl(path) } }
    : /^https?:/iu.test(event.href)
      ? { text: "Открыть", url: event.href }
      : null;
  return { text: lines.join("\n"), keyboard: button ? { inline_keyboard: [[button]] } : undefined };
}

/** The cabinet bot's copy of an artist event. Never throws; 403 (bot not started) is skipped. */
export async function sendAppBotUserNotification(
  prisma: Pick<PrismaClient, "oauth_accounts">,
  event: AppBotNotificationEvent & { userId: string }
): Promise<"sent" | "skipped" | "failed"> {
  const config = getTelegramAppBotConfig();
  if (!config || !isAppBotNotificationKind(event.kind)) return "skipped";
  try {
    const link = await prisma.oauth_accounts.findUnique({
      where: { user_id_provider: { user_id: event.userId, provider: "telegram" } },
      select: { provider_account_id: true }
    });
    if (!link) return "skipped";
    const message = buildAppBotNotification(event, getMiniAppBaseUrl());
    const result = await callBot(
      "sendMessage",
      {
        chat_id: link.provider_account_id,
        text: message.text.slice(0, 4000),
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        ...(message.keyboard ? { reply_markup: message.keyboard } : {})
      },
      config.botToken
    );
    return result.ok ? "sent" : result.status === 403 ? "skipped" : "failed";
  } catch (error) {
    console.error("[telegram-app-bot] notification failed", { kind: event.kind, error });
    return "failed";
  }
}

/**
 * The cabinet bot and the login bot are the same bot (the cabinet moved into the main artist bot):
 * events the cabinet bot sends itself must not come a second time as the login bot's plain text.
 */
export function appBotReplacesLoginBotMessage(kind: string): boolean {
  const appBot = getTelegramAppBotConfig();
  const loginBot = getTelegramSendConfig();
  if (!appBot || !loginBot || appBot.botToken !== loginBot.botToken) return false;
  return kind === "release_approved" || isAppBotNotificationKind(kind);
}

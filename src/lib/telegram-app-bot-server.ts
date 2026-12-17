import { summarizeCabinetRelease } from "@/lib/cabinet-release-server";
import type { CabinetReleaseStatus } from "@/lib/cabinet-types";
import { readOAuthEnv } from "@/lib/oauth-login";
import { prisma } from "@/lib/prisma";
import { isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";
import { getUserBalanceTotals } from "@/lib/finance-service";
import { readImageDimensions } from "@/lib/image-dimensions";
import { addUserSupportMessage, createSupportTicket, SupportAccessError, SupportNotFoundError } from "@/lib/support-service";
import { getBaseUrl } from "@/lib/smart-link-service";
import { supportBodyPreview } from "@/lib/support-attachments";
import { storeSupportImage } from "@/lib/support-image-storage";
import {
  COVER_RULES,
  evaluateCover,
  type AppBotBalance,
  type AppBotDeps,
  type AppBotHomeSummary,
  type AppBotReleaseLine,
  type AppBotShareCard,
  type AppBotSmartLink,
  type AppBotUser,
  type CoverVerdict,
  type SupportSendResult,
  type TelegramDocument,
  type TelegramPhotoSize
} from "@/lib/telegram-app-bot";
import { getTelegramAppBotConfig } from "@/lib/telegram-mini-app";
import { buildMiniAppUrl, getMiniAppBaseUrl } from "@/lib/telegram-mini-app-url";
import { getOwnerView, listPublicLinks, resolveOwner } from "@/lib/legacy/service";
import { isLegacyEnabled } from "@/lib/legacy/sync";
import { careerPath, formatCareerSummary } from "@/lib/legacy/telegram";

const STATUS_LABEL: Record<CabinetReleaseStatus, string> = {
  draft: "📝 Черновик",
  pending_verification: "⏳ На модерации",
  moderation: "⏳ На модерации",
  changes_required: "✏️ Нужны правки",
  rejected: "⛔ Отклонён",
  approved: "✅ Принят",
  distributed: "📦 Отгружен на площадки",
  dsp_confirmed: "🎧 На площадках",
  archived: "🗄 В архиве"
};

export { buildMiniAppUrl, getMiniAppBaseUrl } from "@/lib/telegram-mini-app-url";

async function findUserByTelegram(telegramUserId: string): Promise<AppBotUser | null> {
  const link = await prisma.oauth_accounts.findUnique({
    where: { provider_provider_account_id: { provider: "telegram", provider_account_id: telegramUserId } },
    select: { user: { select: { id: true, name: true } } }
  });
  return link?.user ?? null;
}

const LINK_STATUSES = new Set<CabinetReleaseStatus>(["approved", "distributed", "dsp_confirmed"]);

async function listSmartLinks(userId: string): Promise<AppBotSmartLink[]> {
  const rows = await prisma.release.findMany({
    where: { userId, promo_links: { some: {} } },
    orderBy: { date: "desc" },
    take: 20,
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
  });
  const base = getBaseUrl();
  const links: AppBotSmartLink[] = [];
  for (const row of rows) {
    const shortName = row.promo_links[0]?.shortName;
    if (!shortName || isReleaseHiddenFromCabinet(row.roles)) continue;
    const summary = summarizeCabinetRelease(row);
    if (!LINK_STATUSES.has(summary.status)) continue;
    links.push({ title: summary.title, artist: summary.artist, url: `${base}/l/${shortName}` });
    if (links.length >= 8) break;
  }
  return links;
}

async function getBalance(userId: string): Promise<AppBotBalance | null> {
  try {
    const totals = await getUserBalanceTotals(prisma, userId);
    return {
      available: totals.availableToWithdraw,
      onPayout: totals.pendingPayout,
      awaitingConfirmation: totals.pendingBalance
    };
  } catch (error) {
    console.error("[telegram-app-bot] balance failed", error);
    return null;
  }
}

async function listRecentReleases(userId: string): Promise<{ releases: AppBotReleaseLine[]; drafts: number }> {
  const rows = await prisma.release.findMany({
    where: { userId },
    orderBy: { date: "desc" },
    take: 60,
    select: { id: true, title: true, upc: true, status: true, confirmed: true, preview: true, performer: true, roles: true }
  });
  const releases: AppBotReleaseLine[] = [];
  let drafts = 0;
  for (const row of rows) {
    if (isReleaseHiddenFromCabinet(row.roles)) continue;
    const summary = summarizeCabinetRelease(row);
    if (summary.status === "draft") {
      drafts += 1;
      continue;
    }
    if (releases.length >= 5) continue;
    releases.push({
      title: summary.title,
      artist: summary.artist,
      statusLabel: STATUS_LABEL[summary.status] ?? summary.status,
      upc: summary.upc
    });
  }
  return { releases, drafts };
}

async function listShareCards(userId: string): Promise<AppBotShareCard[]> {
  const rows = await prisma.release.findMany({
    where: { userId, promo_links: { some: {} } },
    orderBy: { date: "desc" },
    take: 40,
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
  });
  const base = getBaseUrl();
  const appBase = getMiniAppBaseUrl();
  const cards: AppBotShareCard[] = [];
  for (const row of rows) {
    const shortName = row.promo_links[0]?.shortName;
    if (!shortName || isReleaseHiddenFromCabinet(row.roles)) continue;
    const summary = summarizeCabinetRelease(row);
    if (!LINK_STATUSES.has(summary.status)) continue;
    const cover = summary.coverUrl;
    cards.push({
      id: row.id,
      title: summary.title,
      artist: summary.artist,
      url: encodeURI(`${base}/l/${shortName}`),
      coverUrl: cover ? (/^https?:/u.test(cover) ? cover : `${appBase}${cover.startsWith("/") ? "" : "/"}${cover}`) : null
    });
  }
  return cards;
}

async function getHomeSummary(userId: string): Promise<AppBotHomeSummary> {
  const [recent, balance, openTickets] = await Promise.all([
    listRecentReleases(userId),
    getBalance(userId),
    prisma.supportTicket.count({ where: { userId, status: { not: "CLOSED" } } }).catch(() => 0)
  ]);
  return { lastRelease: recent.releases[0] ?? null, available: balance?.available ?? null, openTickets };
}

async function sendSupportMessage(userId: string, ticketId: string, text: string): Promise<SupportSendResult> {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId }, select: { userId: true, status: true } }).catch(() => null);
  if (!ticket || ticket.userId !== userId) return "not_found";
  if (ticket.status === "CLOSED") return "closed";
  try {
    await addUserSupportMessage({ prisma, userId, ticketId, body: text.slice(0, 4000) });
    return "sent";
  } catch (error) {
    if (error instanceof SupportNotFoundError || error instanceof SupportAccessError) return "not_found";
    throw error;
  }
}

async function openSupportTicket(userId: string, text: string): Promise<{ id: string } | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
  if (!user) return null;
  const firstLine = supportBodyPreview(text).split("\n")[0]?.replace(/^📎 /u, "").trim() ?? "";
  const subject = `Из Telegram: ${firstLine.length > 60 ? `${firstLine.slice(0, 59)}…` : firstLine || "вопрос"}`;
  try {
    const ticket = await createSupportTicket({ prisma, userId, userName: user.name, userEmail: user.email, subject, body: text.slice(0, 4000) });
    return { id: ticket.id };
  } catch (error) {
    console.error("[telegram-app-bot] ticket failed", error);
    return null;
  }
}

/** getFile + download through TELEGRAM_API_BASE (the relay on production); null when it cannot. */
async function downloadTelegramFile(fileId: string): Promise<Uint8Array | null> {
  const config = getTelegramAppBotConfig();
  if (!config) return null;
  const apiBase = (readOAuthEnv("TELEGRAM_API_BASE") || "https://api.telegram.org").replace(/\/+$/u, "");
  const relaySecret = readOAuthEnv("TELEGRAM_RELAY_SECRET");
  const headers: Record<string, string> = relaySecret ? { "X-Relay-Secret": relaySecret } : {};
  try {
    const meta = (await fetch(`${apiBase}/bot${config.botToken}/getFile`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: fileId }),
      signal: AbortSignal.timeout(10_000)
    }).then((response) => response.json())) as { ok?: boolean; result?: { file_path?: string; file_size?: number } };
    const path = meta.result?.file_path;
    if (!meta.ok || !path) return null;
    const response = await fetch(`${apiBase}/file/bot${config.botToken}/${path}`, { headers, signal: AbortSignal.timeout(30_000) });
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    console.error("[telegram-app-bot] file download failed", error);
    return null;
  }
}

/** The wizard's cover rules for a picture sent as a file. */
async function checkCover(file: TelegramDocument): Promise<CoverVerdict | null> {
  if (!file.file_id) return null;
  if ((file.file_size ?? 0) > COVER_RULES.maxBytes) {
    return { ok: false, problems: ["Файл больше 20 МБ."], width: null, height: null };
  }
  const bytes = await downloadTelegramFile(file.file_id);
  return bytes ? evaluateCover({ dims: readImageDimensions(bytes), sizeBytes: bytes.byteLength }) : null;
}

/** A photo for support, stored like a screenshot from the site chat. */
async function saveSupportPhoto(userId: string, photo: TelegramPhotoSize): Promise<string | null> {
  if (!photo.file_id) return null;
  const bytes = await downloadTelegramFile(photo.file_id);
  if (!bytes) return null;
  try {
    const stored = await storeSupportImage(userId, bytes, "image/jpeg");
    return stored.ok ? stored.key : null;
  } catch (error) {
    console.error("[telegram-app-bot] support photo upload failed", error);
    return null;
  }
}

/**
 * The /start banner. Telegram fetches it by URL; where the server is closed to Telegram (production
 * talks to it through the relay, TELEGRAM_API_BASE) the relay passes /brand/ pictures through.
 */
function welcomePhotoUrl(): string {
  const relay = readOAuthEnv("TELEGRAM_API_BASE").replace(/\/+$/u, "");
  return `${relay || getMiniAppBaseUrl()}/brand/tg-welcome.jpg`;
}

async function getCareer(userId: string) {
  const owner = await resolveOwner(prisma, userId, "PARTNER") ?? await resolveOwner(prisma, userId, "ARTIST");
  if (!owner) return null;
  const [view, links] = await Promise.all([getOwnerView(prisma, owner), listPublicLinks(prisma, owner)]);
  const token = links[0]?.token;
  return {
    text: formatCareerSummary(view),
    url: buildMiniAppUrl(careerPath(owner.ownerType)),
    passportUrl: token && /^[A-Za-z0-9_-]{16}$/u.test(token)
      ? new URL(`/legacy/p/${token}`, getMiniAppBaseUrl()).href
      : undefined
  };
}

export const appBotDeps: AppBotDeps = {
  welcomePhotoUrl: welcomePhotoUrl(),
  miniAppUrl: buildMiniAppUrl,
  findUserByTelegram,
  listRecentReleases,
  listSmartLinks,
  getBalance,
  getHomeSummary,
  getCareer: isLegacyEnabled() ? getCareer : undefined,
  sendSupportMessage,
  openSupportTicket,
  checkCover,
  saveSupportPhoto,
  listShareCards,
  // On unless TELEGRAM_APP_BOT_INLINE=0: needs /setinline in BotFather (done for both bots).
  inlineSharing: readOAuthEnv("TELEGRAM_APP_BOT_INLINE") !== "0"
};

/**
 * Stops the loading spinner on a pressed button. Best effort: on production it goes through the
 * relay (TELEGRAM_API_BASE), which must allow answerCallbackQuery; without it the spinner just
 * times out on its own.
 */
export async function answerAppBotCallback(botToken: string, callbackQueryId: string): Promise<void> {
  const apiBase = (readOAuthEnv("TELEGRAM_API_BASE") || "https://api.telegram.org").replace(/\/+$/u, "");
  const relaySecret = readOAuthEnv("TELEGRAM_RELAY_SECRET");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (relaySecret) headers["X-Relay-Secret"] = relaySecret;
  await fetch(`${apiBase}/bot${botToken}/answerCallbackQuery`, {
    method: "POST",
    headers,
    body: JSON.stringify({ callback_query_id: callbackQueryId }),
    signal: AbortSignal.timeout(5_000)
  }).catch(() => undefined);
}

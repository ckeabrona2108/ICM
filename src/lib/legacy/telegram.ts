/**
 * Legacy in the cabinet bot (@icecreammusictrackbot): unlock / level notifications and the /career screen.
 * Uses the existing bot config, the relay (TELEGRAM_API_BASE + X-Relay-Secret) and the existing
 * Telegram link (oauth_accounts). Financial awards are redacted in outbound messages.
 * A historical backfill sends at most one summary, and only if the owner enables Telegram notifications.
 */
import type { PrismaClient } from "@prisma/client";

import { readOAuthEnv } from "@/lib/oauth-login";
import { getTelegramAppBotConfig } from "@/lib/telegram-mini-app";
import { buildMiniAppUrl } from "@/lib/telegram-mini-app-url";

import { getAchievement } from "./catalog";
import { optional } from "./db";
import { CAREER_LEVELS, levelTitle } from "./levels";
import { RARITY_STYLES } from "./rarity";
import { DEFAULT_PREFERENCES, readProfile } from "./store";
import type { OwnerType } from "./types";
import type { LegacyView } from "./view";

const escapeHtml = (value: string) => value.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
const fmt = (value: number) => new Intl.NumberFormat("ru-RU").format(value);

export function careerPath(ownerType: OwnerType): string {
  return ownerType === "ARTIST" ? "/dashboard/career" : "/dashboard/partner/legacy";
}

export function buildUnlockMessage(params: { achievementId: string; xp: number; showFinance: boolean }): string | null {
  const definition = getAchievement(params.achievementId);
  if (!definition) return null;
  if (definition.private && !params.showFinance) {
    return ["🏆 <b>Новое достижение!</b>", "", "Открыто приватное достижение. Посмотрите его в разделе «Моя карьера».", "", "ICECREAMMUSIC LEGACY"].join("\n");
  }
  return [
    "🏆 <b>Новое достижение!</b>",
    "",
    `<b>${escapeHtml(definition.title)}</b>`,
    escapeHtml(definition.unlockedDescription),
    "",
    `${RARITY_STYLES[definition.rarity].label} достижение.`,
    params.xp > 0 ? `+${fmt(params.xp)} XP.` : "Коллекционная награда.",
    "",
    "ICECREAMMUSIC LEGACY"
  ].join("\n");
}

export function buildLevelMessage(level: number, ownerType: OwnerType): string {
  return ["⭐ <b>Новый уровень!</b>", "", `Уровень ${level} — <b>${escapeHtml(levelTitle(findLevel(level), ownerType))}</b>.`, "", "ICECREAMMUSIC LEGACY"].join("\n");
}

function findLevel(level: number) {
  return CAREER_LEVELS.find((item) => item.level === level) ?? CAREER_LEVELS[0];
}

export function buildSummaryMessage(params: { count: number; xp: number; levelAfter: number; ownerType: OwnerType; historical: boolean }): string {
  return [
    params.historical ? "📜 <b>Твоя история уже началась.</b>" : "🏆 <b>Новые достижения!</b>",
    "",
    params.historical ? "Мы восстановили достижения за предыдущие годы." : "",
    `Открыто достижений: <b>${fmt(params.count)}</b> · +${fmt(params.xp)} XP.`,
    `Карьерный уровень: <b>${params.levelAfter}</b> — ${escapeHtml(levelTitle(findLevel(params.levelAfter), params.ownerType))}.`,
    "",
    "ICECREAMMUSIC LEGACY"
  ].filter((line, index, lines) => line !== "" || lines[index - 1] !== "").join("\n");
}

/** The /career screen of the bot. Never includes money. */
export function formatCareerSummary(view: LegacyView): string {
  const lines = [
    "🏛 <b>ICECREAMMUSIC LEGACY</b>",
    "",
    `Уровень <b>${view.level.level}</b> — ${escapeHtml(view.level.title)}`,
    `Опыт: <b>${fmt(view.level.xp)} XP</b>${view.level.remaining !== null ? ` · до следующего уровня ${fmt(view.level.remaining)} XP` : ""}`,
    `Достижений: <b>${view.unlockedCount}</b> из ${view.totalCount}`
  ];
  const recent = view.recent.filter((card) => !card.private).slice(0, 3);
  if (recent.length) lines.push("", "<b>Последние награды</b>", ...recent.map((card) => `• ${escapeHtml(card.title)} · ${card.rarityLabel}`));
  const near = view.near.filter((card) => !card.private).slice(0, 3);
  if (near.length) {
    lines.push("", "<b>Ты почти у цели</b>", ...near.map((card) => `• ${escapeHtml(card.title)}: ${fmt(Math.floor(card.current ?? 0))} / ${fmt(card.target ?? 0)}`));
  }
  return lines.join("\n");
}

async function callBot(method: string, body: Record<string, unknown>, botToken: string): Promise<{ ok: boolean; status: number }> {
  const apiBase = (readOAuthEnv("TELEGRAM_API_BASE") || "https://api.telegram.org").replace(/\/+$/u, "");
  const relaySecret = readOAuthEnv("TELEGRAM_RELAY_SECRET");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (relaySecret) headers["X-Relay-Secret"] = relaySecret;
  const response = await fetch(`${apiBase}/bot${botToken}/${method}`, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(8_000) });
  return { ok: response.ok, status: response.status };
}

async function chatIdFor(db: PrismaClient, ownerType: OwnerType, ownerId: string): Promise<string | null> {
  const [row] = await db.$queryRaw<Array<{ provider_account_id: string }>>`
    SELECT o.provider_account_id FROM icecream.oauth_accounts o
    WHERE o.provider = 'telegram' AND o.user_id = (
      CASE WHEN ${ownerType} = 'ARTIST' THEN ${ownerId}::uuid
           ELSE (SELECT user_id FROM icecream.partner_accounts WHERE id = ${ownerId}::uuid) END)`;
  return row?.provider_account_id ?? null;
}

/**
 * Sends pending Legacy notifications of one owner. Each row is claimed atomically (pending → sending)
 * so two workers can never send the same message twice.
 */
export async function deliverTelegramNotifications(db: PrismaClient, ownerType: OwnerType, ownerId: string): Promise<void> {
  const config = getTelegramAppBotConfig();
  const profile = await readProfile(db, ownerType, ownerId);
  const preferences = { ...DEFAULT_PREFERENCES, ...(profile?.preferences ?? {}) };
  const chatId = config && preferences.telegram ? await chatIdFor(db, ownerType, ownerId).catch(() => null) : null;
  const claimed = (await optional(() => db.$queryRaw<Array<{ id: string; kind: string; payload: Record<string, unknown> }>>`
    UPDATE icecream.legacy_notifications SET telegram_state = ${chatId ? "sending" : "skipped"}
    WHERE id IN (
      SELECT id FROM icecream.legacy_notifications
      WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid AND telegram_state = 'pending'
      ORDER BY created_at LIMIT 10 FOR UPDATE SKIP LOCKED)
    RETURNING id::text, kind, payload`)) ?? [];
  if (!chatId || !config) return;
  for (const row of claimed) {
    let text: string | null = null;
    if (row.kind === "unlock") text = buildUnlockMessage({ achievementId: String(row.payload.achievementId), xp: Number(row.payload.xp ?? 0), showFinance: false });
    if (row.kind === "level") text = buildLevelMessage(Number(row.payload.level), ownerType);
    if (row.kind === "summary") {
      const achievements = Array.isArray(row.payload.achievements) ? row.payload.achievements : [];
      text = buildSummaryMessage({ count: achievements.length, xp: Number(row.payload.xp ?? 0), levelAfter: Number(row.payload.levelAfter ?? 1), ownerType, historical: row.payload.historical === true });
    }
    let state = "skipped";
    if (text) {
      const result = await callBot("sendMessage", {
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: [[{ text: "Моя карьера", web_app: { url: buildMiniAppUrl(careerPath(ownerType)) } }]] }
      }, config.botToken).catch(() => ({ ok: false, status: 0 }));
      state = result.ok ? "sent" : result.status === 403 ? "blocked" : "failed";
    }
    await db.$executeRaw`UPDATE icecream.legacy_notifications SET telegram_state = ${state} WHERE id = ${row.id}::uuid`;
  }
}

import { createHmac, randomBytes, randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";

import { PartnerPlatformError, sealPartnerSecret, unsealPartnerSecret } from "@/lib/partner-platform";

/**
 * A label's own Telegram bot. The label makes it with @BotFather and gives us the token; its artists
 * link their chat from the cabinet (a one-time /start code), and their notifications come from the
 * label's bot instead of ours, so our name never shows. Outgoing calls go through the same relay
 * as our bots (TELEGRAM_API_BASE + TELEGRAM_RELAY_SECRET on production); the webhook answers
 * /start in the response body. Stored in platform_settings `partner_platform_telegram:<partnerId>`.
 */
const KEY = (partnerId: string) => `partner_platform_telegram:${partnerId}`;
const CODE_TTL_MS = 30 * 60 * 1000;
const TOKEN_PATTERN = /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/u;

export interface LabelBotLink {
  chatId: number;
  linkedAt: string;
  name: string | null;
}

export interface LabelBotState {
  tokenSealed: string;
  username: string;
  botId: number;
  connectedAt: string;
  links: Record<string, LabelBotLink>;
  codes: Record<string, { userId: string; expiresAt: string }>;
}

type Fetch = typeof fetch;
type Db = Pick<PrismaClient, "platform_settings">;

function telegramBase(): { base: string; relaySecret: string | null } {
  return {
    base: (process.env.TELEGRAM_API_BASE?.trim() || "https://api.telegram.org").replace(/\/+$/u, ""),
    relaySecret: process.env.TELEGRAM_RELAY_SECRET?.trim() || null
  };
}

async function tg<T>(token: string, method: string, body: Record<string, unknown>, fetchImpl: Fetch = fetch): Promise<{ ok: boolean; result?: T; description?: string }> {
  const { base, relaySecret } = telegramBase();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (relaySecret) headers["X-Relay-Secret"] = relaySecret;
  // Through the relay, partner bots use its /connect/ door: it lets through getMe, setWebhook and
  // the rest a bot needs to be set up, not only sendMessage.
  const path = relaySecret ? `/connect/bot${token}/${method}` : `/bot${token}/${method}`;
  try {
    const response = await fetchImpl(`${base}${path}`, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    return (await response.json().catch(() => ({ ok: false, description: `HTTP ${response.status}` }))) as { ok: boolean; result?: T; description?: string };
  } catch (error) {
    return { ok: false, description: error instanceof Error ? error.message : "network" };
  }
}

function parseState(value: unknown): LabelBotState | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.tokenSealed !== "string" || typeof row.username !== "string" || typeof row.botId !== "number") return null;
  const links: Record<string, LabelBotLink> = {};
  for (const [userId, link] of Object.entries((row.links as Record<string, unknown>) ?? {})) {
    const item = link as Record<string, unknown>;
    if (item && typeof item.chatId === "number" && typeof item.linkedAt === "string") links[userId] = { chatId: item.chatId, linkedAt: item.linkedAt, name: typeof item.name === "string" ? item.name : null };
  }
  const codes: LabelBotState["codes"] = {};
  for (const [code, entry] of Object.entries((row.codes as Record<string, unknown>) ?? {})) {
    const item = entry as Record<string, unknown>;
    if (item && typeof item.userId === "string" && typeof item.expiresAt === "string") codes[code] = { userId: item.userId, expiresAt: item.expiresAt };
  }
  return { tokenSealed: row.tokenSealed, username: row.username, botId: row.botId, connectedAt: typeof row.connectedAt === "string" ? row.connectedAt : new Date(0).toISOString(), links, codes };
}

export async function readLabelBot(db: Db, partnerId: string): Promise<LabelBotState | null> {
  const row = await db.platform_settings.findUnique({ where: { key: KEY(partnerId) }, select: { value_json: true } });
  return parseState(row?.value_json);
}

async function updateLabelBot<T>(prisma: PrismaClient, partnerId: string, actorId: string, change: (state: LabelBotState | null) => { state: LabelBotState | null; result: T }): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const key = KEY(partnerId);
    await tx.platform_settings.upsert({ where: { key }, create: { id: randomUUID(), key, value_json: {} as Prisma.InputJsonValue, updated_by_id: actorId }, update: {} });
    await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${key} FOR UPDATE`;
    const { state, result } = change(await readLabelBot(tx, partnerId));
    await tx.platform_settings.update({ where: { key }, data: { value_json: (state ?? {}) as unknown as Prisma.InputJsonValue, updated_by_id: actorId } });
    return result;
  });
}

/** The secret Telegram sends back with every update of this label's bot. */
export function labelBotWebhookSecret(partnerId: string, token: string): string {
  return createHmac("sha256", token).update(`icm-label-bot:${partnerId}`).digest("hex").slice(0, 48);
}

export function labelBotWebhookUrl(partnerId: string): string {
  const own = process.env.PARTNER_TELEGRAM_WEBHOOK_BASE?.trim();
  if (own) return `${own.replace(/\/+$/u, "")}/api/telegram/label/${partnerId}`;
  // Telegram cannot reach the production server directly: with the relay configured, updates come
  // in through its /label-hook/ door, which passes them on to /api/telegram/label/<id>.
  const { base, relaySecret } = telegramBase();
  if (relaySecret && !/api\.telegram\.org/u.test(base)) return `${base}/label-hook/${partnerId}`;
  const site = (process.env.NEXTAUTH_URL?.trim() || "https://www.icecreammusic.net").replace(/\/+$/u, "");
  return `${site}/api/telegram/label/${partnerId}`;
}

/** The label gives its bot token: we check it, point the bot's webhook at us and keep the token sealed. */
export async function connectLabelBot(prisma: PrismaClient, params: { partnerId: string; actorId: string; token: unknown; brandName: string; fetchImpl?: Fetch }): Promise<{ username: string }> {
  const token = typeof params.token === "string" ? params.token.trim() : "";
  if (!TOKEN_PATTERN.test(token)) throw new PartnerPlatformError("Это не похоже на токен бота. Он выглядит так: 1234567890:AAH…, его даёт @BotFather.");
  const me = await tg<{ id: number; username: string; is_bot: boolean }>(token, "getMe", {}, params.fetchImpl);
  if (!me.ok || !me.result?.is_bot) throw new PartnerPlatformError("Telegram не принял токен. Скопируйте его из @BotFather ещё раз.");
  const hook = await tg(token, "setWebhook", { url: labelBotWebhookUrl(params.partnerId), secret_token: labelBotWebhookSecret(params.partnerId, token), allowed_updates: ["message"], drop_pending_updates: true }, params.fetchImpl);
  if (!hook.ok) throw new PartnerPlatformError(`Не удалось подключить бота: ${hook.description ?? "Telegram не ответил"}. Попробуйте ещё раз.`);
  await tg(token, "setMyCommands", { commands: [{ command: "start", description: "Подключить уведомления" }, { command: "stop", description: "Отключить уведомления" }] }, params.fetchImpl);
  await tg(token, "setMyShortDescription", { short_description: `Уведомления для артистов ${params.brandName}: релизы, выплаты, сообщения.`.slice(0, 120) }, params.fetchImpl);
  const sealed = sealPartnerSecret(params.partnerId, token);
  await updateLabelBot(prisma, params.partnerId, params.actorId, (state) => ({
    // The same bot again keeps the artists linked; another bot starts over (its chats are new).
    state: { tokenSealed: sealed, username: me.result!.username, botId: me.result!.id, connectedAt: new Date().toISOString(), links: state?.botId === me.result!.id ? state.links : {}, codes: {} },
    result: null
  }));
  return { username: me.result.username };
}

export async function disconnectLabelBot(prisma: PrismaClient, params: { partnerId: string; actorId: string; fetchImpl?: Fetch }): Promise<void> {
  const state = await readLabelBot(prisma, params.partnerId);
  if (state) {
    const token = safeToken(params.partnerId, state);
    if (token) await tg(token, "deleteWebhook", {}, params.fetchImpl);
  }
  await updateLabelBot(prisma, params.partnerId, params.actorId, () => ({ state: null, result: null }));
}

function safeToken(partnerId: string, state: LabelBotState): string | null {
  try {
    return unsealPartnerSecret(partnerId, state.tokenSealed);
  } catch {
    return null;
  }
}

/** A one-time link that opens the label's bot and ties the artist's chat to his account. */
export async function createLinkCode(prisma: PrismaClient, params: { partnerId: string; userId: string; now?: Date }): Promise<string> {
  const now = params.now ?? new Date();
  return updateLabelBot(prisma, params.partnerId, params.userId, (state) => {
    if (!state) throw new PartnerPlatformError("Лейбл ещё не подключил своего бота.");
    const code = randomBytes(12).toString("base64url");
    const codes = Object.fromEntries(Object.entries(state.codes).filter(([, entry]) => new Date(entry.expiresAt).getTime() > now.getTime() && entry.userId !== params.userId));
    codes[code] = { userId: params.userId, expiresAt: new Date(now.getTime() + CODE_TTL_MS).toISOString() };
    return { state: { ...state, codes }, result: `https://t.me/${state.username}?start=${code}` };
  });
}

export async function unlinkArtist(prisma: PrismaClient, params: { partnerId: string; userId: string }): Promise<void> {
  await updateLabelBot(prisma, params.partnerId, params.userId, (state) => {
    if (!state) return { state, result: null };
    const links = { ...state.links };
    delete links[params.userId];
    return { state: { ...state, links }, result: null };
  });
}

interface TelegramMessageUpdate {
  message?: { chat?: { id?: number; type?: string }; from?: { first_name?: string; username?: string }; text?: string };
}

/** One update of the label's bot. Returns the reply to put in the webhook response, or null. */
export async function handleLabelBotUpdate(
  prisma: PrismaClient,
  params: { partnerId: string; ownerUserId: string; brandName: string; cabinetUrl: string; update: TelegramMessageUpdate; now?: Date }
): Promise<Record<string, unknown> | null> {
  const message = params.update.message;
  const chatId = message?.chat?.id;
  if (typeof chatId !== "number" || message?.chat?.type !== "private") return null;
  const text = (message.text ?? "").trim();
  const reply = (body: string) => ({ method: "sendMessage", chat_id: chatId, text: body, disable_web_page_preview: true });
  const now = params.now ?? new Date();
  if (text === "/stop") {
    await updateLabelBot(prisma, params.partnerId, params.ownerUserId, (state) => {
      if (!state) return { state, result: null };
      const links = Object.fromEntries(Object.entries(state.links).filter(([, link]) => link.chatId !== chatId));
      return { state: { ...state, links }, result: null };
    });
    return reply(`Уведомления от ${params.brandName} отключены. Включить снова — в кабинете: ${params.cabinetUrl}`);
  }
  const code = /^\/start\s+([A-Za-z0-9_-]{8,64})$/u.exec(text)?.[1];
  if (!code) return reply(`Это бот ${params.brandName}. Чтобы получать уведомления о релизах и выплатах, нажмите «Подключить Telegram» в кабинете: ${params.cabinetUrl}`);
  const name = message.from?.username ? `@${message.from.username}` : message.from?.first_name ?? null;
  const linked = await updateLabelBot(prisma, params.partnerId, params.ownerUserId, (state) => {
    const entry = state?.codes[code];
    if (!state || !entry || new Date(entry.expiresAt).getTime() < now.getTime()) return { state, result: false };
    const codes = { ...state.codes };
    delete codes[code];
    return { state: { ...state, codes, links: { ...state.links, [entry.userId]: { chatId, linkedAt: now.toISOString(), name } } }, result: true };
  });
  return reply(
    linked
      ? `Готово! Уведомления от ${params.brandName} — о релизах, выплатах и сообщениях — будут приходить сюда. Отключить: /stop`
      : `Ссылка устарела. Откройте кабинет и нажмите «Подключить Telegram» ещё раз: ${params.cabinetUrl}`
  );
}

/** Sends one notification to an artist through his label's bot. False when he is not linked. */
export async function sendLabelBotMessage(prisma: PrismaClient, params: { partnerId: string; userId: string; text: string; url?: string | null; fetchImpl?: Fetch }): Promise<boolean> {
  const state = await readLabelBot(prisma, params.partnerId).catch(() => null);
  const link = state?.links[params.userId];
  if (!state || !link) return false;
  const token = safeToken(params.partnerId, state);
  if (!token) return false;
  const body: Record<string, unknown> = { chat_id: link.chatId, text: params.text.slice(0, 3900), disable_web_page_preview: true };
  if (params.url && /^https:\/\//u.test(params.url)) body.reply_markup = { inline_keyboard: [[{ text: "Открыть кабинет", url: params.url }]] };
  const sent = await tg(token, "sendMessage", body, params.fetchImpl);
  if (!sent.ok && /blocked|deactivated|chat not found/iu.test(sent.description ?? "")) await unlinkArtist(prisma, { partnerId: params.partnerId, userId: params.userId }).catch(() => undefined);
  return sent.ok;
}

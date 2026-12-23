import { randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";

import { PartnerPlatformError } from "@/lib/partner-platform";

/**
 * The chat between a label and each of its artists: one thread per artist, text only, links
 * clickable on screen. Kept in platform_settings: `partner_platform_chat:<partnerId>:<artistId>`
 * holds the messages, `partner_platform_chat_index:<partnerId>` the list the label sees (last
 * message, unread on each side). No migration needed.
 */
const THREAD_KEY = (partnerId: string, artistId: string) => `partner_platform_chat:${partnerId}:${artistId}`;
const INDEX_KEY = (partnerId: string) => `partner_platform_chat_index:${partnerId}`;
const MAX_MESSAGES = 500;
export const CHAT_MESSAGE_LIMIT = 2000;
/** A new message wakes the other side by mail/bell only if he has not heard from this thread lately. */
export const CHAT_NOTIFY_QUIET_MS = 15 * 60 * 1000;

export type ChatSide = "artist" | "label";

export interface ChatMessage {
  id: string;
  from: ChatSide;
  text: string;
  at: string;
}

export interface ChatThreadSummary {
  artistUserId: string;
  lastText: string;
  lastFrom: ChatSide;
  lastAt: string;
  unreadForLabel: number;
  unreadForArtist: number;
  /** When each side was last woken by mail about this thread. */
  notifiedLabelAt: string | null;
  notifiedArtistAt: string | null;
}

type Db = Pick<PrismaClient, "platform_settings">;

function parseMessage(value: unknown): ChatMessage | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.text !== "string" || typeof row.at !== "string") return null;
  if (row.from !== "artist" && row.from !== "label") return null;
  return { id: row.id, from: row.from, text: row.text, at: row.at };
}

function parseSummary(artistUserId: string, value: unknown): ChatThreadSummary | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.lastAt !== "string") return null;
  const count = (key: string) => (typeof row[key] === "number" && (row[key] as number) > 0 ? Math.floor(row[key] as number) : 0);
  return {
    artistUserId,
    lastText: typeof row.lastText === "string" ? row.lastText : "",
    lastFrom: row.lastFrom === "label" ? "label" : "artist",
    lastAt: row.lastAt,
    unreadForLabel: count("unreadForLabel"),
    unreadForArtist: count("unreadForArtist"),
    notifiedLabelAt: typeof row.notifiedLabelAt === "string" ? row.notifiedLabelAt : null,
    notifiedArtistAt: typeof row.notifiedArtistAt === "string" ? row.notifiedArtistAt : null
  };
}

export async function readChatThread(db: Db, partnerId: string, artistUserId: string): Promise<ChatMessage[]> {
  const row = await db.platform_settings.findUnique({ where: { key: THREAD_KEY(partnerId, artistUserId) }, select: { value_json: true } });
  const items = row?.value_json && typeof row.value_json === "object" ? (row.value_json as { items?: unknown }).items : null;
  return Array.isArray(items) ? items.map(parseMessage).filter((item): item is ChatMessage => item !== null) : [];
}

export async function readChatIndex(db: Db, partnerId: string): Promise<ChatThreadSummary[]> {
  const row = await db.platform_settings.findUnique({ where: { key: INDEX_KEY(partnerId) }, select: { value_json: true } });
  const value = row?.value_json && typeof row.value_json === "object" ? (row.value_json as Record<string, unknown>) : {};
  return Object.entries(value)
    .map(([artistUserId, summary]) => parseSummary(artistUserId, summary))
    .filter((item): item is ChatThreadSummary => item !== null)
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

async function lock(tx: Prisma.TransactionClient, key: string, actorId: string, empty: Prisma.InputJsonValue) {
  await tx.platform_settings.upsert({ where: { key }, create: { id: randomUUID(), key, value_json: empty, updated_by_id: actorId }, update: {} });
  await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${key} FOR UPDATE`;
}

function cleanText(value: unknown): string {
  const text = typeof value === "string" ? value.replace(/\r\n?/gu, "\n").replace(/\n{4,}/gu, "\n\n\n").trim() : "";
  if (!text) throw new PartnerPlatformError("Напишите сообщение.");
  if (text.length > CHAT_MESSAGE_LIMIT) throw new PartnerPlatformError(`Сообщение длинное — до ${CHAT_MESSAGE_LIMIT} символов.`);
  return text;
}

export interface SentChatMessage {
  message: ChatMessage;
  /** The other side should be woken (mail / bell): he has not been told about this thread lately. */
  notify: boolean;
}

/** One message into the thread; the other side's unread count goes up. */
export async function sendChatMessage(
  prisma: PrismaClient,
  params: { partnerId: string; artistUserId: string; from: ChatSide; actorId: string; text: unknown; now?: Date }
): Promise<SentChatMessage> {
  const text = cleanText(params.text);
  const now = params.now ?? new Date();
  const message: ChatMessage = { id: randomUUID(), from: params.from, text, at: now.toISOString() };
  return prisma.$transaction(async (tx) => {
    const threadKey = THREAD_KEY(params.partnerId, params.artistUserId);
    const indexKey = INDEX_KEY(params.partnerId);
    await lock(tx, indexKey, params.actorId, {});
    await lock(tx, threadKey, params.actorId, { items: [] });
    const items = [...(await readChatThread(tx, params.partnerId, params.artistUserId)), message].slice(-MAX_MESSAGES);
    await tx.platform_settings.update({ where: { key: threadKey }, data: { value_json: { items } as unknown as Prisma.InputJsonValue, updated_by_id: params.actorId } });
    const index = await readChatIndex(tx, params.partnerId);
    const previous = index.find((item) => item.artistUserId === params.artistUserId);
    const toLabel = params.from === "artist";
    const lastNotified = toLabel ? previous?.notifiedLabelAt : previous?.notifiedArtistAt;
    const unreadBefore = toLabel ? previous?.unreadForLabel ?? 0 : previous?.unreadForArtist ?? 0;
    // Wake the reader once per burst: when he had read everything, or was last told a while ago.
    const notify = unreadBefore === 0 || !lastNotified || now.getTime() - new Date(lastNotified).getTime() > CHAT_NOTIFY_QUIET_MS;
    const summary: ChatThreadSummary = {
      artistUserId: params.artistUserId,
      lastText: text.slice(0, 160),
      lastFrom: params.from,
      lastAt: message.at,
      unreadForLabel: toLabel ? unreadBefore + 1 : 0,
      unreadForArtist: toLabel ? 0 : unreadBefore + 1,
      notifiedLabelAt: toLabel && notify ? message.at : previous?.notifiedLabelAt ?? null,
      notifiedArtistAt: !toLabel && notify ? message.at : previous?.notifiedArtistAt ?? null
    };
    const next = Object.fromEntries([...index.filter((item) => item.artistUserId !== params.artistUserId), summary].map(({ artistUserId, ...rest }) => [artistUserId, rest]));
    await tx.platform_settings.update({ where: { key: indexKey }, data: { value_json: next as unknown as Prisma.InputJsonValue, updated_by_id: params.actorId } });
    return { message, notify };
  });
}

/** The reader opened the thread: his unread count goes to zero. */
export async function markChatRead(prisma: PrismaClient, params: { partnerId: string; artistUserId: string; side: ChatSide; actorId: string }): Promise<void> {
  const index = await readChatIndex(prisma, params.partnerId);
  const summary = index.find((item) => item.artistUserId === params.artistUserId);
  if (!summary || (params.side === "label" ? summary.unreadForLabel : summary.unreadForArtist) === 0) return;
  await prisma.$transaction(async (tx) => {
    const indexKey = INDEX_KEY(params.partnerId);
    await lock(tx, indexKey, params.actorId, {});
    const fresh = await readChatIndex(tx, params.partnerId);
    const next = Object.fromEntries(
      fresh.map(({ artistUserId, ...rest }) => [
        artistUserId,
        artistUserId === params.artistUserId ? { ...rest, ...(params.side === "label" ? { unreadForLabel: 0 } : { unreadForArtist: 0 }) } : rest
      ])
    );
    await tx.platform_settings.update({ where: { key: indexKey }, data: { value_json: next as unknown as Prisma.InputJsonValue, updated_by_id: params.actorId } });
  });
}

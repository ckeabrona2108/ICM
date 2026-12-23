import { randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";

import { getActivePartnerAccount } from "@/lib/partner-account";
import { markStatementMailed } from "@/lib/partner-platform-payouts";
import { mailStatement, statementPdfFor } from "@/lib/partner-platform-statement";

/**
 * «Отправить отчёты всем» for a label with many artists: our mail service takes only so many
 * letters an hour, so the statements go into one queue (platform_settings
 * `partner_platform_mail_queue`) and leave a few a minute, within PARTNER_MAIL_PER_HOUR
 * (60 by default) for all labels together. A letter that failed is tried twice more.
 */
const KEY = "partner_platform_mail_queue";
const PER_RUN = 5;
const MAX_ATTEMPTS = 3;

export interface QueuedStatement {
  partnerId: string;
  partnerUserId: string;
  actorId: string;
  reportId: string;
  partyKey: string;
  role: "owner" | "participant" | null;
  attempts: number;
  queuedAt: string;
}

interface QueueState {
  items: QueuedStatement[];
  /** When letters left in the last hour, to keep within the hourly budget. */
  sent: string[];
}

export function hourlyBudget(): number {
  const value = Number(process.env.PARTNER_MAIL_PER_HOUR);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 60;
}

function parseState(value: unknown): QueueState {
  const row = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const items = (Array.isArray(row.items) ? row.items : []).filter(
    (item): item is QueuedStatement =>
      Boolean(item) && typeof item === "object" && typeof (item as QueuedStatement).partnerId === "string" && typeof (item as QueuedStatement).reportId === "string" && typeof (item as QueuedStatement).partyKey === "string"
  );
  const sent = (Array.isArray(row.sent) ? row.sent : []).filter((item): item is string => typeof item === "string");
  return { items, sent };
}

const sameLetter = (a: Pick<QueuedStatement, "partnerId" | "reportId" | "partyKey">, b: Pick<QueuedStatement, "partnerId" | "reportId" | "partyKey">) =>
  a.partnerId === b.partnerId && a.reportId === b.reportId && a.partyKey === b.partyKey;

async function updateQueue<T>(prisma: PrismaClient, change: (state: QueueState) => { state: QueueState; result: T }): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.platform_settings.upsert({ where: { key: KEY }, create: { id: randomUUID(), key: KEY, value_json: { items: [], sent: [] } as Prisma.InputJsonValue }, update: {} });
    await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${KEY} FOR UPDATE`;
    const row = await tx.platform_settings.findUnique({ where: { key: KEY }, select: { value_json: true } });
    const { state, result } = change(parseState(row?.value_json));
    await tx.platform_settings.update({ where: { key: KEY }, data: { value_json: state as unknown as Prisma.InputJsonValue } });
    return result;
  });
}

/** Puts letters in the queue, skipping ones already waiting. Returns how many are now waiting for this label. */
export async function queueStatements(prisma: PrismaClient, letters: Array<Omit<QueuedStatement, "attempts" | "queuedAt">>, now = new Date()): Promise<number> {
  return updateQueue(prisma, (state) => {
    const items = [...state.items];
    for (const letter of letters) {
      if (!items.some((item) => sameLetter(item, letter))) items.push({ ...letter, attempts: 0, queuedAt: now.toISOString() });
    }
    const partnerIds = new Set(letters.map((letter) => letter.partnerId));
    return { state: { ...state, items }, result: items.filter((item) => partnerIds.has(item.partnerId)).length };
  });
}

/** How many of this label's letters still wait. */
export async function queuedStatementCount(prisma: PrismaClient, partnerId: string): Promise<number> {
  const row = await prisma.platform_settings.findUnique({ where: { key: KEY }, select: { value_json: true } });
  return parseState(row?.value_json).items.filter((item) => item.partnerId === partnerId).length;
}

/** Takes what the hour allows (at most PER_RUN), oldest first; the caller sends them. */
export function takeDue(state: QueueState, now: Date, budget = hourlyBudget(), limit = PER_RUN): { state: QueueState; taken: QueuedStatement[] } {
  const hourAgo = now.getTime() - 3600_000;
  const sent = state.sent.filter((at) => new Date(at).getTime() > hourAgo);
  const room = Math.max(0, Math.min(limit, budget - sent.length));
  const taken = state.items.slice(0, room);
  return { state: { items: state.items.slice(taken.length), sent: [...sent, ...taken.map(() => now.toISOString())] }, taken };
}

/** One beat: sends the letters the hour allows. Failed ones go back to the end of the queue. */
export async function drainStatementQueue(prisma: PrismaClient, now = new Date()): Promise<{ sent: number; failed: number; left: number }> {
  const taken = await updateQueue(prisma, (state) => {
    const { state: next, taken: picked } = takeDue(state, now);
    return { state: next, result: picked };
  });
  let sent = 0;
  let failed = 0;
  const retry: QueuedStatement[] = [];
  for (const item of taken) {
    const ok = await sendQueued(prisma, item).catch((error) => {
      console.error("[partner-mail-queue] letter failed", { partnerId: item.partnerId, reportId: item.reportId, error: error instanceof Error ? error.message : error });
      return false;
    });
    if (ok) sent += 1;
    else {
      failed += 1;
      if (item.attempts + 1 < MAX_ATTEMPTS) retry.push({ ...item, attempts: item.attempts + 1 });
    }
  }
  const left = await updateQueue(prisma, (state) => {
    const items = [...state.items, ...retry.filter((item) => !state.items.some((other) => sameLetter(other, item)))];
    return { state: { ...state, items }, result: items.length };
  });
  return { sent, failed, left };
}

async function sendQueued(prisma: PrismaClient, item: QueuedStatement): Promise<boolean> {
  const partner = await getActivePartnerAccount(prisma, item.partnerUserId);
  if (!partner || partner.id !== item.partnerId) return true; // the label is gone: drop the letter
  const result = await statementPdfFor(prisma, { partner, reportId: item.reportId, partyKey: item.partyKey, role: item.role ?? undefined });
  if (!result || !result.line.artistEmail || result.line.mailedAt) return true; // nothing to send any more
  const sent = await mailStatement({ partner, line: result.line, pdf: result.pdf, cabinet: Boolean(result.line.artistUserId) });
  if (sent) await markStatementMailed(prisma, { partnerId: partner.id, userId: item.actorId, reportId: item.reportId, partyKey: item.partyKey });
  return sent;
}

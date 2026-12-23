import { randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";

import { PartnerPlatformError, sealPartnerSecret, unsealPartnerSecret } from "@/lib/partner-platform";
import { buildArtistPayoutLines, markLinesPaid, type ArtistPayoutLine } from "@/lib/partner-platform-payouts";

/**
 * Payout requests on a label platform, like ours: the artist asks for what he has earned and says
 * where to send it; the label sees who, how much and where, pays it itself, and marks it paid or
 * declines it with a reason. A request covers whole unpaid quarterly lines, so a paid request marks
 * exactly those lines paid and the statements stay in step. Payment details are kept sealed.
 * Stored in platform_settings `partner_platform_payout_requests:<partnerId>`.
 */
const KEY = (partnerId: string) => `partner_platform_payout_requests:${partnerId}`;

export const PAYOUT_METHODS = {
  card: "Банковская карта",
  sbp: "СБП по номеру телефона",
  account: "Счёт в банке",
  other: "Другое"
} as const;
export type PayoutMethod = keyof typeof PAYOUT_METHODS;

export interface PayoutRequestLine {
  reportId: string;
  partyKey: string;
  quarterLabel: string;
  role: "owner" | "participant";
  amount: number;
}

export interface PayoutRequest {
  id: string;
  userId: string;
  name: string;
  email: string;
  amount: number;
  lines: PayoutRequestLine[];
  method: PayoutMethod;
  detailsSealed: string;
  comment: string | null;
  createdAt: string;
  status: "pending" | "paid" | "declined" | "cancelled";
  decidedAt: string | null;
  /** The label's word: a payment note when paid, the reason when declined. */
  note: string | null;
}

export type PayoutRequestView = Omit<PayoutRequest, "detailsSealed"> & { details: string };

function parseRequest(value: unknown): PayoutRequest | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.userId !== "string" || typeof row.amount !== "number" || typeof row.detailsSealed !== "string" || typeof row.createdAt !== "string") return null;
  const status = row.status === "paid" || row.status === "declined" || row.status === "cancelled" ? row.status : "pending";
  const method = typeof row.method === "string" && row.method in PAYOUT_METHODS ? (row.method as PayoutMethod) : "other";
  const lines = (Array.isArray(row.lines) ? row.lines : []).filter(
    (line): line is PayoutRequestLine => Boolean(line) && typeof (line as PayoutRequestLine).reportId === "string" && typeof (line as PayoutRequestLine).partyKey === "string"
  );
  return {
    id: row.id,
    userId: row.userId,
    name: typeof row.name === "string" ? row.name : "",
    email: typeof row.email === "string" ? row.email : "",
    amount: row.amount,
    lines,
    method,
    detailsSealed: row.detailsSealed,
    comment: typeof row.comment === "string" ? row.comment : null,
    createdAt: row.createdAt,
    status,
    decidedAt: typeof row.decidedAt === "string" ? row.decidedAt : null,
    note: typeof row.note === "string" ? row.note : null
  };
}

export async function readPayoutRequests(db: Pick<PrismaClient, "platform_settings">, partnerId: string): Promise<PayoutRequest[]> {
  const row = await db.platform_settings.findUnique({ where: { key: KEY(partnerId) }, select: { value_json: true } });
  const value = row?.value_json;
  const list = value && typeof value === "object" && Array.isArray((value as { items?: unknown }).items) ? (value as { items: unknown[] }).items : [];
  return list.map(parseRequest).filter((item): item is PayoutRequest => item !== null);
}

async function updateRequests<T>(prisma: PrismaClient, partnerId: string, actorId: string, change: (items: PayoutRequest[]) => { items: PayoutRequest[]; result: T }): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const key = KEY(partnerId);
    await tx.platform_settings.upsert({ where: { key }, create: { id: randomUUID(), key, value_json: { items: [] } as Prisma.InputJsonValue, updated_by_id: actorId }, update: {} });
    await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${key} FOR UPDATE`;
    const { items, result } = change(await readPayoutRequests(tx, partnerId));
    await tx.platform_settings.update({ where: { key }, data: { value_json: { items } as unknown as Prisma.InputJsonValue, updated_by_id: actorId } });
    return result;
  });
}

const lineKey = (line: { reportId: string; partyKey: string }) => `${line.reportId}:${line.partyKey}`;

/** Lines the artist can still ask for: unpaid, above zero, not in a request that waits. */
export function requestableLines(lines: ArtistPayoutLine[], requests: PayoutRequest[], userId: string): ArtistPayoutLine[] {
  const held = new Set(requests.filter((request) => request.userId === userId && request.status === "pending").flatMap((request) => request.lines.map(lineKey)));
  return lines.filter((line) => !line.paidAt && line.amount > 0 && !held.has(lineKey(line)));
}

export function viewRequest(partnerId: string, request: PayoutRequest): PayoutRequestView {
  const { detailsSealed, ...rest } = request;
  let details = "";
  try {
    details = unsealPartnerSecret(partnerId, detailsSealed);
  } catch {
    details = "— не удалось прочитать реквизиты —";
  }
  return { ...rest, details };
}

const round = (value: number) => Math.round(value * 100) / 100;

/** The artist asks for everything he has earned and not yet received. */
export async function createPayoutRequest(
  prisma: PrismaClient,
  params: { partnerId: string; partnerUserId: string; userId: string; name: string; email: string; method: unknown; details: unknown; comment?: unknown; now?: Date }
): Promise<PayoutRequest> {
  const method = typeof params.method === "string" && params.method in PAYOUT_METHODS ? (params.method as PayoutMethod) : null;
  if (!method) throw new PartnerPlatformError("Выберите, куда перевести.");
  const details = typeof params.details === "string" ? params.details.trim() : "";
  if (details.length < 6) throw new PartnerPlatformError("Укажите реквизиты: номер карты или телефона, банк и получателя.");
  if (details.length > 600) throw new PartnerPlatformError("Реквизиты слишком длинные — до 600 символов.");
  const comment = typeof params.comment === "string" && params.comment.trim() ? params.comment.trim().slice(0, 300) : null;
  const lines = await buildArtistPayoutLines(prisma, { partnerId: params.partnerId, partnerUserId: params.partnerUserId, artistUserId: params.userId });
  const detailsSealed = sealPartnerSecret(params.partnerId, details);
  return updateRequests(prisma, params.partnerId, params.userId, (items) => {
    const open = requestableLines(lines, items, params.userId);
    if (!open.length) throw new PartnerPlatformError("Сейчас нечего выводить: всё выплачено или уже в заявке.");
    const request: PayoutRequest = {
      id: randomUUID(),
      userId: params.userId,
      name: params.name,
      email: params.email,
      amount: round(open.reduce((sum, line) => sum + line.amount, 0)),
      lines: open.map((line) => ({ reportId: line.reportId, partyKey: line.partyKey, quarterLabel: line.quarterLabel, role: line.role, amount: line.amount })),
      method,
      detailsSealed,
      comment,
      createdAt: (params.now ?? new Date()).toISOString(),
      status: "pending",
      decidedAt: null,
      note: null
    };
    return { items: [request, ...items].slice(0, 500), result: request };
  });
}

/** The artist takes back a request the label has not handled yet. */
export async function cancelPayoutRequest(prisma: PrismaClient, params: { partnerId: string; userId: string; requestId: unknown }): Promise<void> {
  await updateRequests(prisma, params.partnerId, params.userId, (items) => {
    const request = items.find((item) => item.id === params.requestId && item.userId === params.userId);
    if (!request) throw new PartnerPlatformError("Заявка не найдена.");
    if (request.status !== "pending") throw new PartnerPlatformError("Лейбл уже ответил на эту заявку.");
    return { items: items.map((item) => (item === request ? { ...item, status: "cancelled" as const, decidedAt: new Date().toISOString() } : item)), result: null };
  });
}

/** The label paid the request (its lines become paid) or declines it with a reason. */
export async function decidePayoutRequest(
  prisma: PrismaClient,
  params: { partnerId: string; actorId: string; requestId: unknown; decision: unknown; note?: unknown; now?: Date }
): Promise<PayoutRequest> {
  if (params.decision !== "paid" && params.decision !== "declined") throw new PartnerPlatformError("Выберите: выплачено или отклонить.");
  const note = typeof params.note === "string" && params.note.trim() ? params.note.trim().slice(0, 300) : null;
  if (params.decision === "declined" && (!note || note.length < 3)) throw new PartnerPlatformError("Напишите артисту, почему отклоняете.");
  const at = params.now ?? new Date();
  const decided = await updateRequests(prisma, params.partnerId, params.actorId, (items) => {
    const request = items.find((item) => item.id === params.requestId);
    if (!request) throw new PartnerPlatformError("Заявка не найдена.");
    if (request.status !== "pending") throw new PartnerPlatformError("На заявку уже ответили.");
    const next: PayoutRequest = { ...request, status: params.decision as "paid" | "declined", decidedAt: at.toISOString(), note };
    return { items: items.map((item) => (item === request ? next : item)), result: next };
  });
  if (decided.status === "paid") await markLinesPaid(prisma, { partnerId: params.partnerId, userId: params.actorId, lines: decided.lines, paidAt: at });
  return decided;
}

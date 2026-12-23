import type { Prisma, PrismaClient } from "@prisma/client";

import { normalizeReleaseCoverUrl } from "@/lib/release-cover";
import type { PartnerAccount } from "@/lib/partner-account";
import type { PartnerPlatformPrices } from "@/lib/partner-platform";
import { withReleaseLifecycleState } from "@/lib/release-counts";
import { buildPartnerAccountPaymentUsage, mergeReleaseRolesPaymentUsage, type PartnerAccountTier } from "@/lib/release-quota";

/**
 * A release of a partner platform artist: the artist sends it → pays the partner (if the partner
 * set a price) → the partner checks it → «Отправить в ICECREAMMUSIC» moves it to the partner's
 * account and into our moderation as a partner release. Kept in release.roles.partnerPlatform;
 * until it is sent the release stays a draft for us (lifecycle "draft"), so it never shows in
 * the moderation queue.
 */
type Db = PrismaClient | Prisma.TransactionClient;

export type PartnerPlatformReleaseState = "awaiting_payment" | "review" | "returned" | "sent";

export interface PartnerPlatformReleaseMark {
  partnerId: string;
  artistUserId: string;
  state: PartnerPlatformReleaseState;
  priceRub: number;
  paid: { providerPaymentId: string; amountRub: number; paidAt: string } | null;
  pendingPayment: { ref: string; providerPaymentId: string; amountRub: number; createdAt: string } | null;
  submittedAt: string;
  returnedReason: string | null;
  returnedAt: string | null;
  sentAt: string | null;
  /** Without a cashier: when the artist said he paid by the label's requisites. */
  manualClaimAt?: string | null;
  /** Sent by the label's own server through the API, not by an artist from the cabinet. */
  source?: "api" | null;
}

export class PartnerPlatformReleaseError extends Error {}

const STATES: readonly PartnerPlatformReleaseState[] = ["awaiting_payment", "review", "returned", "sent"];

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

export function readPartnerPlatformMark(roles: unknown): PartnerPlatformReleaseMark | null {
  const mark = asRecord(asRecord(roles)?.partnerPlatform);
  if (!mark || !str(mark.partnerId) || !str(mark.artistUserId) || !(STATES as readonly unknown[]).includes(mark.state)) return null;
  const paid = asRecord(mark.paid);
  const pending = asRecord(mark.pendingPayment);
  return {
    partnerId: mark.partnerId as string,
    artistUserId: mark.artistUserId as string,
    state: mark.state as PartnerPlatformReleaseState,
    priceRub: typeof mark.priceRub === "number" ? mark.priceRub : 0,
    paid:
      paid && str(paid.providerPaymentId) && typeof paid.amountRub === "number"
        ? { providerPaymentId: paid.providerPaymentId as string, amountRub: paid.amountRub, paidAt: str(paid.paidAt) ?? "" }
        : null,
    pendingPayment:
      pending && str(pending.ref) && str(pending.providerPaymentId) && typeof pending.amountRub === "number"
        ? { ref: pending.ref as string, providerPaymentId: pending.providerPaymentId as string, amountRub: pending.amountRub, createdAt: str(pending.createdAt) ?? "" }
        : null,
    submittedAt: str(mark.submittedAt) ?? "",
    returnedReason: str(mark.returnedReason),
    returnedAt: str(mark.returnedAt),
    sentAt: str(mark.sentAt),
    manualClaimAt: str(mark.manualClaimAt),
    source: mark.source === "api" ? "api" : null
  };
}

export function withPartnerPlatformMark(roles: unknown, mark: PartnerPlatformReleaseMark): Record<string, unknown> {
  return { ...(asRecord(roles) ?? {}), partnerPlatform: mark };
}

export function partnerPlatformReleasePrice(prices: PartnerPlatformPrices, type: string | null | undefined): number {
  if (type === "album") return prices.album;
  if (type === "ep") return prices.ep;
  return prices.single;
}

/**
 * The mark for an artist's (re)submission. A release paid once stays paid: sending it again after
 * the partner returned it goes straight back to review.
 */
export function nextSubmissionMark(params: {
  current: PartnerPlatformReleaseMark | null;
  partnerId: string;
  artistUserId: string;
  priceRub: number;
  now?: Date;
}): PartnerPlatformReleaseMark {
  const current = params.current?.partnerId === params.partnerId ? params.current : null;
  if (current?.state === "sent") throw new PartnerPlatformReleaseError("Релиз уже отправлен лейблом на модерацию.");
  const paid = current?.paid ?? null;
  const needsPayment = !paid && params.priceRub > 0;
  return {
    partnerId: params.partnerId,
    artistUserId: params.artistUserId,
    state: needsPayment ? "awaiting_payment" : "review",
    priceRub: paid ? paid.amountRub : params.priceRub,
    paid,
    pendingPayment: needsPayment ? current?.pendingPayment ?? null : null,
    submittedAt: (params.now ?? new Date()).toISOString(),
    returnedReason: null,
    returnedAt: null,
    sentAt: null,
    manualClaimAt: needsPayment ? current?.manualClaimAt ?? null : null
  };
}

/** Commission tier our royalty import uses for a partner platform release: 90% → 10%, 95% → 5%. */
export function partnerPlatformCommissionTier(lifetime: boolean): PartnerAccountTier {
  return lifetime ? "api_lifetime" : "standard";
}

type ReleaseRow = { id: string; userId: string; title: string; performer: string | null; type: string; date: Date; roles: unknown; status: string; upc: string | null };

async function lockPartnerRelease(tx: Prisma.TransactionClient, releaseId: string, partnerId: string): Promise<{ row: ReleaseRow; mark: PartnerPlatformReleaseMark }> {
  await tx.$executeRaw`SELECT 1 FROM icecream.release WHERE id = ${releaseId}::uuid FOR UPDATE`;
  const row = (await tx.release.findUnique({
    where: { id: releaseId },
    select: { id: true, userId: true, title: true, performer: true, type: true, date: true, roles: true, status: true, upc: true }
  })) as ReleaseRow | null;
  const mark = row ? readPartnerPlatformMark(row.roles) : null;
  if (!row || !mark || mark.partnerId !== partnerId) throw new PartnerPlatformReleaseError("Релиз не найден.");
  return { row, mark };
}

/**
 * The partner sends a checked release to us: it moves to the partner's account (royalties,
 * statistics and reports go to the partner) and enters moderation as a partner release.
 */
export async function sendPartnerPlatformRelease(
  prisma: PrismaClient,
  params: { partner: PartnerAccount; releaseId: string; lifetime: boolean; now?: Date }
): Promise<{ artistUserId: string; title: string }> {
  return prisma.$transaction(async (tx) => {
    const { row, mark } = await lockPartnerRelease(tx, params.releaseId, params.partner.id);
    if (mark.state !== "review") throw new PartnerPlatformReleaseError(mark.state === "sent" ? "Релиз уже отправлен." : "Релиз ещё не готов к отправке.");
    const roles = asRecord(row.roles) ?? {};
    const submission = asRecord(roles.submissionData) ?? {};
    const usage = buildPartnerAccountPaymentUsage({
      partnerAccountId: params.partner.id,
      tier: partnerPlatformCommissionTier(params.lifetime),
      usedAt: params.now
    });
    const merged = mergeReleaseRolesPaymentUsage(roles, usage, { ...submission, partnerCode: params.partner.releaseCode });
    const next = withPartnerPlatformMark(withReleaseLifecycleState(merged, "moderation"), {
      ...mark,
      state: "sent",
      sentAt: (params.now ?? new Date()).toISOString()
    });
    await tx.release.update({
      where: { id: row.id },
      data: { userId: params.partner.userId, confirmed: true, status: "moderating", roles: next as Prisma.InputJsonValue }
    });
    return { artistUserId: mark.artistUserId, title: row.title };
  });
}

/** The partner returns a release to the artist with a reason; it stays paid. */
export async function returnPartnerPlatformRelease(
  prisma: PrismaClient,
  params: { partner: PartnerAccount; releaseId: string; reason: unknown; now?: Date }
): Promise<{ artistUserId: string; title: string; reason: string }> {
  const reason = typeof params.reason === "string" ? params.reason.replace(/\s+/gu, " ").trim().slice(0, 500) : "";
  if (reason.length < 3) throw new PartnerPlatformReleaseError("Напишите, что исправить — артист это увидит.");
  return prisma.$transaction(async (tx) => {
    const { row, mark } = await lockPartnerRelease(tx, params.releaseId, params.partner.id);
    if (mark.state !== "review") throw new PartnerPlatformReleaseError("Вернуть можно только релиз на проверке.");
    const next = withPartnerPlatformMark(row.roles, { ...mark, state: "returned", returnedReason: reason, returnedAt: (params.now ?? new Date()).toISOString() });
    await tx.release.update({ where: { id: row.id }, data: { roles: next as Prisma.InputJsonValue } });
    return { artistUserId: mark.artistUserId, title: row.title, reason };
  });
}

export interface PartnerPlatformReleaseItem {
  id: string;
  title: string;
  performer: string | null;
  type: string;
  date: string;
  coverUrl: string | null;
  upc: string | null;
  /** Our moderation status once sent: moderation, approved, rejected, changes_required… */
  lifecycle: string | null;
  mark: PartnerPlatformReleaseMark;
  artistName: string;
  artistEmail: string;
}

type ListRow = { id: string; title: string; performer: string | null; type: string; date: Date; roles: unknown; upc: string | null; cover: string | null; name: string | null; email: string };

function toItem(row: ListRow): PartnerPlatformReleaseItem | null {
  const mark = readPartnerPlatformMark(row.roles);
  if (!mark) return null;
  const lifecycle = str(asRecord(row.roles)?.lifecycleState);
  return {
    id: row.id,
    title: row.title,
    performer: row.performer,
    type: row.type,
    date: row.date.toISOString(),
    coverUrl: normalizeReleaseCoverUrl(row.cover, row.id),
    upc: row.upc,
    lifecycle,
    mark,
    artistName: row.name ?? "",
    artistEmail: row.email
  };
}

const LIST_SELECT = `SELECT r.id::text AS id, r.title, r.performer, r.type::text AS type, r.date, r.roles, r.upc, r.preview AS cover, u.name, u.email
  FROM icecream.release r JOIN icecream."user" u ON u.id = (r.roles->'partnerPlatform'->>'artistUserId')::uuid`;

/** Every release artists sent to the partner, newest first. */
export async function listPartnerPlatformReleases(db: Db, partnerId: string): Promise<PartnerPlatformReleaseItem[]> {
  const rows = await db.$queryRawUnsafe<ListRow[]>(
    `${LIST_SELECT} WHERE r.roles->'partnerPlatform'->>'partnerId' = $1 ORDER BY r.roles->'partnerPlatform'->>'submittedAt' DESC LIMIT 500`,
    partnerId
  );
  return rows.flatMap((row) => toItem(row) ?? []);
}

/** The artist's own releases on the platform (drafts with him, sent ones with the partner). */
export async function listMemberPlatformReleases(db: Db, userId: string): Promise<PartnerPlatformReleaseItem[]> {
  const rows = await db.$queryRawUnsafe<ListRow[]>(
    `${LIST_SELECT} WHERE r.roles->'partnerPlatform'->>'artistUserId' = $1 ORDER BY r.roles->'partnerPlatform'->>'submittedAt' DESC LIMIT 500`,
    userId
  );
  return rows.flatMap((row) => toItem(row) ?? []);
}

export const PARTNER_PLATFORM_STATE_LABEL: Record<PartnerPlatformReleaseState, string> = {
  awaiting_payment: "Ждёт оплаты",
  review: "На проверке у лейбла",
  returned: "Возвращён на правки",
  sent: "Отправлен на модерацию"
};

/** The release is one an artist sent to this partner (any state): the partner may look at it. */
export async function isPartnerPlatformRelease(db: Db, partnerId: string, releaseId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/iu.test(releaseId)) return false;
  const release = await db.release.findUnique({ where: { id: releaseId }, select: { roles: true } });
  return readPartnerPlatformMark(release?.roles)?.partnerId === partnerId;
}

/**
 * Releases a label's artist made that the label has sent on: they belong to the label's account
 * from then on, yet the artist still sees them in his lists, release pages and smart links.
 */
export async function memberSentReleaseIds(db: Db, userId: string): Promise<string[]> {
  if (!/^[0-9a-f-]{36}$/iu.test(userId)) return [];
  const rows = await db.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id::text AS id FROM icecream.release WHERE roles->'partnerPlatform'->>'artistUserId' = $1 AND roles->'partnerPlatform'->>'state' = 'sent' AND "userId"::text <> $1 LIMIT 500`,
    userId
  );
  return rows.map((row) => row.id);
}

/** Where-clause for "the user's releases": his own and those his label sent on for him. */
export async function ownOrSentReleaseWhere(db: Db, userId: string): Promise<Prisma.releaseWhereInput> {
  const sent = await memberSentReleaseIds(db, userId).catch(() => []);
  return sent.length ? { OR: [{ userId }, { id: { in: sent } }] } : { userId };
}

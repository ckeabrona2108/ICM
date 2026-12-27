import { Prisma, type PrismaClient } from "@prisma/client";

import { isAnyPrismaTableMissingError } from "@/lib/prisma-errors";
import { getReleaseDeletionState } from "@/lib/release-deletion-state";
import { getActiveReleaseModerationClaim } from "@/lib/release-moderation-claim";
import { getReleasePaymentUsageFromRoles } from "@/lib/release-quota";
import { loadReleaseDecisionDates, readReleaseTimeline } from "@/lib/release-timeline";

const TABLES = ["icecream.moderation_shipments", "moderation_shipments"];
/** Moscow has no daylight saving: a month starts at 00:00 UTC+3. */
const MOSCOW_OFFSET_MS = 3 * 60 * 60_000;

export interface ShipmentRow {
  id: string;
  release_id: string;
  moderator_id: string;
  moderator_name: string | null;
  release_title: string;
  artist_name: string | null;
  payment_type: string | null;
  payment_detail: string | null;
  is_edit: boolean;
  claimed_at: Date | null;
  shipped_at: Date;
}

interface AcceptedRelease {
  release: { status: string; roles: unknown; title: string | null; performer?: string | null };
  /** The live release: the original when an edited copy was merged into it. */
  releaseId: string;
  merged: boolean;
}

/** What the report line says about the release, from its state before the decision. */
export function buildShipment({ release, releaseId, merged }: AcceptedRelease) {
  const usage = getReleasePaymentUsageFromRoles(release.roles);
  return {
    release_id: releaseId,
    release_title: release.title?.trim() || "Без названия",
    artist_name: release.performer?.trim() || null,
    payment_type: usage?.type ?? null,
    payment_detail: (usage?.type === "subscription" ? usage.plan : usage?.partnerCode)?.slice(0, 120) ?? null,
    is_edit: merged || readReleaseTimeline(release.roles).approvedAt !== null
  };
}

/**
 * Writes an accepted release to the moderator who both took it to work and accepted it. Anything else
 * (an admin accepted it, or nobody took it) is counted for nobody; an admin can add it by hand.
 * Never throws: a missed report line must not undo or fail an approval.
 */
export async function recordShipment(prisma: PrismaClient, params: AcceptedRelease & { approvedBy: string }): Promise<void> {
  try {
    const claim = getActiveReleaseModerationClaim(params.release.status, params.release.roles);
    if (claim?.adminId !== params.approvedBy) return;
    const moderator = await prisma.moderator_access.findUnique({
      where: { user_id: params.approvedBy },
      select: { user: { select: { name: true } } }
    });
    if (!moderator) return;
    await prisma.moderation_shipments.create({
      data: {
        ...buildShipment(params),
        moderator_id: params.approvedBy,
        moderator_name: moderator.user.name.slice(0, 160),
        claimed_at: new Date(claim.claimedAt)
      }
    });
  } catch (error) {
    if (!isAnyPrismaTableMissingError(error, [...TABLES, "icecream.moderator_access", "moderator_access"])) {
      console.error("[moderation-report] shipment not recorded", { releaseId: params.releaseId, error });
    }
  }
}

export type PaymentGroup = "subscription" | "paid" | "partner" | "free" | "unknown";

export const GROUP_LABELS: Record<PaymentGroup, string> = {
  subscription: "По подписке",
  paid: "Оплачены отдельно",
  partner: "Код партнёра",
  free: "Бесплатные",
  unknown: "Оплата не указана"
};

export function describeShipmentPayment(type: string | null, detail: string | null): { group: PaymentGroup; label: string } {
  switch (type) {
    case "subscription":
      return { group: "subscription", label: detail ? `Подписка ${detail}` : "Подписка" };
    case "standalone_payment":
      return { group: "paid", label: "Оплачен отдельно" };
    case "partner_code":
      return { group: "partner", label: detail ? `Код партнёра ${detail}` : "Код партнёра" };
    case "partner_account":
      return { group: "partner", label: "Кабинет партнёра" };
    case "free_first_release":
      return { group: "free", label: "Бесплатный релиз" };
    case "referral_bonus":
      return { group: "free", label: "Бонус за друзей" };
    default:
      return { group: "unknown", label: "Оплата не указана" };
  }
}

export interface ReportMonth {
  /** 1–12 */
  month: number;
  title: string;
  releases: number;
  edits: number;
  totals: Array<{ group: PaymentGroup; label: string; count: number }>;
  rows: Array<{
    id: string;
    releaseId: string;
    title: string;
    artist: string | null;
    moderatorId: string;
    moderator: string;
    group: PaymentGroup | null;
    payment: string;
    isEdit: boolean;
    /** "27.12" */
    date: string;
    /** "2026-12-27" */
    isoDate: string;
    /** "вс" */
    weekday: string;
    /** When it was taken to work: "10:05", with the day if it was another one; null when not known. */
    from: string | null;
    /** When it was accepted: "12:40" */
    to: string;
  }>;
}

export const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const inMoscow = (date: Date) => new Date(date.getTime() + MOSCOW_OFFSET_MS);
const twoDigits = (value: number) => String(value).padStart(2, "0");

export function dayAndMonth(date: Date): string {
  const at = inMoscow(date);
  return `${twoDigits(at.getUTCDate())}.${twoDigits(at.getUTCMonth() + 1)}`;
}

const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const isoDay = (date: Date) => inMoscow(date).toISOString().slice(0, 10);
export const clock = (date: Date) => inMoscow(date).toISOString().slice(11, 16);

export function moscowMonth(now: Date = new Date()): number {
  return inMoscow(now).getUTCMonth() + 1;
}

export function moscowYear(now: Date = new Date()): number {
  return inMoscow(now).getUTCFullYear();
}

function yearRange(year: number) {
  return {
    gte: new Date(Date.UTC(year, 0, 1) - MOSCOW_OFFSET_MS),
    lt: new Date(Date.UTC(year + 1, 0, 1) - MOSCOW_OFFSET_MS)
  };
}

/** This year back to the first one with releases: a new year appears by itself on 1 January, Moscow time. */
export function reportYears(first: Date | null, now: Date = new Date()): number[] {
  const current = moscowYear(now);
  const from = first ? Math.min(moscowYear(first), current) : current;
  return Array.from({ length: current - from + 1 }, (_, index) => current - index);
}

/** Newest month first; months without releases are left out. */
export function groupShipments(rows: ShipmentRow[], names: ReadonlyMap<string, string> = new Map()): ReportMonth[] {
  const months = new Map<number, ShipmentRow[]>();
  for (const row of rows) {
    const month = inMoscow(row.shipped_at).getUTCMonth() + 1;
    months.set(month, [...(months.get(month) ?? []), row]);
  }
  return [...months.entries()]
    .sort(([a], [b]) => b - a)
    .map(([month, list]) => {
      const counted = list.filter((row) => !row.is_edit);
      const groups = counted.map((row) => describeShipmentPayment(row.payment_type, row.payment_detail).group);
      return {
        month,
        title: MONTHS[month - 1]!,
        releases: counted.length,
        edits: list.length - counted.length,
        totals: (Object.keys(GROUP_LABELS) as PaymentGroup[])
          .map((group) => ({ group, label: GROUP_LABELS[group], count: groups.filter((item) => item === group).length }))
          .filter((item) => item.count > 0),
        rows: [...list]
          .sort((a, b) => b.shipped_at.getTime() - a.shipped_at.getTime())
          .map((row) => {
            const payment = describeShipmentPayment(row.payment_type, row.payment_detail);
            return {
              id: row.id,
              releaseId: row.release_id,
              title: row.release_title,
              artist: row.artist_name,
              moderatorId: row.moderator_id,
              moderator: names.get(row.moderator_id) ?? row.moderator_name ?? "Модератор",
              group: row.is_edit ? null : payment.group,
              payment: row.is_edit ? "Правка" : payment.label,
              isEdit: row.is_edit,
              date: dayAndMonth(row.shipped_at),
              isoDate: isoDay(row.shipped_at),
              weekday: WEEKDAYS[inMoscow(row.shipped_at).getUTCDay()]!,
              from: !row.claimed_at
                ? null
                : isoDay(row.claimed_at) === isoDay(row.shipped_at)
                  ? clock(row.claimed_at)
                  : `${dayAndMonth(row.claimed_at)} ${clock(row.claimed_at)}`,
              to: clock(row.shipped_at)
            };
          })
      };
    });
}

export interface ModerationReport {
  year: number;
  years: number[];
  people: Array<{ id: string; name: string }>;
  months: ReportMonth[];
  /** Releases that still exist and can be opened. */
  openable: Set<string>;
}

/** `moderatorId` null: everybody (admins only). Returns null until the table is created. */
export async function loadModerationReport(
  prisma: PrismaClient,
  params: { moderatorId: string | null; year: number; withPeople: boolean }
): Promise<ModerationReport | null> {
  try {
    const mine = params.moderatorId ? { moderator_id: params.moderatorId } : {};
    const [rows, first, everybody] = await Promise.all([
      prisma.moderation_shipments.findMany({ where: { ...mine, shipped_at: yearRange(params.year) } }),
      prisma.moderation_shipments.findFirst({ where: mine, orderBy: { shipped_at: "asc" }, select: { shipped_at: true } }),
      params.withPeople
        ? prisma.moderation_shipments.findMany({
            distinct: ["moderator_id"],
            orderBy: [{ moderator_id: "asc" }, { shipped_at: "desc" }],
            select: { moderator_id: true, moderator_name: true }
          })
        : []
    ]);
    const [users, releases] = await Promise.all([
      everybody.length
        ? prisma.user.findMany({ where: { id: { in: everybody.map((row) => row.moderator_id) } }, select: { id: true, name: true } })
        : [],
      rows.length
        ? prisma.release.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.release_id))] } }, select: { id: true } })
        : []
    ]);
    const names = new Map(users.map((user) => [user.id, user.name]));
    return {
      year: params.year,
      years: reportYears(first?.shipped_at ?? null),
      people: everybody
        .map((row) => ({ id: row.moderator_id, name: names.get(row.moderator_id) ?? row.moderator_name ?? "Модератор" }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru")),
      months: groupShipments(rows, names),
      openable: new Set(releases.map((release) => release.id))
    };
  } catch (error) {
    if (isAnyPrismaTableMissingError(error, TABLES)) return null;
    throw error;
  }
}

export interface Shipper {
  id: string;
  name: string;
}

/** Who a release can be written to: invited moderators, also before they set a password. */
export async function listShippers(prisma: PrismaClient): Promise<Shipper[]> {
  const users = await prisma.user.findMany({
    where: { moderator_access: { isNot: null } },
    select: { id: true, name: true, email: true }
  });
  return users
    .map((user) => ({
      id: user.id,
      // Two people with one name are told apart by email.
      name: users.some((other) => other.id !== user.id && other.name === user.name) ? `${user.name} (${user.email})` : user.name
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

export interface UnmarkedRelease {
  id: string;
  title: string;
  artist: string | null;
  date: string;
  group: PaymentGroup;
  payment: string;
}

/** Accepted releases of the month that are in nobody's report: accepted by an admin, not taken to work, or accepted before the report existed. */
export async function listUnmarkedReleases(prisma: PrismaClient, year: number, month: number): Promise<UnmarkedRelease[]> {
  // Only the needed parts of `roles`: whole, with lyrics, it is heavy for hundreds of releases.
  const rows = await prisma.$queryRaw<Array<{ id: string; title: string; performer: string | null; roles: unknown }>>(Prisma.sql`
    SELECT r.id::text AS id, r.title, r.performer,
      jsonb_build_object(
        'timeline', r.roles::jsonb->'timeline',
        'paymentUsage', r.roles::jsonb->'paymentUsage',
        'releaseUsageType', r.roles::jsonb->'releaseUsageType',
        'releaseUsageUsedAt', r.roles::jsonb->'releaseUsageUsedAt',
        'releasePartnerCode', r.roles::jsonb->'releasePartnerCode',
        'releasedViaSubscription', r.roles::jsonb->'releasedViaSubscription',
        'deletionRequest', r.roles::jsonb->'deletionRequest',
        'submissionData', jsonb_build_object('paymentSnapshot', r.roles::jsonb->'submissionData'->'paymentSnapshot')
      ) AS roles
    FROM "icecream"."release" r
    WHERE r.status::text = 'approved'
      AND r.roles::jsonb->>'mergedIntoReleaseId' IS NULL
      AND r.roles::jsonb->'catalogBinding' IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM "icecream"."moderation_shipments" s WHERE s.release_id = r.id AND NOT s.is_edit
      )
  `);
  const visible = rows.filter((row) => getReleaseDeletionState(row.roles)?.status !== "deleted");
  const decisions = await loadReleaseDecisionDates(prisma, visible.map((row) => row.id));
  return visible
    .map((row) => ({ row, at: decisions.get(row.id)?.approvedAt ?? readReleaseTimeline(row.roles).approvedAt }))
    .filter((item): item is { row: (typeof rows)[number]; at: Date } =>
      Boolean(item.at && moscowYear(item.at) === year && moscowMonth(item.at) === month)
    )
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .map(({ row, at }) => {
      const usage = getReleasePaymentUsageFromRoles(row.roles);
      const payment = describeShipmentPayment(usage?.type ?? null, (usage?.type === "subscription" ? usage.plan : usage?.partnerCode) ?? null);
      return { id: row.id, title: row.title.trim() || "Без названия", artist: row.performer?.trim() || null, date: dayAndMonth(at), group: payment.group, payment: payment.label };
    });
}

/** Whose report the release is in now. */
export async function readReleaseShipper(prisma: PrismaClient, releaseId: string): Promise<Shipper | null> {
  const row = await prisma.moderation_shipments.findFirst({
    where: { release_id: releaseId, is_edit: false },
    orderBy: { shipped_at: "desc" },
    select: { moderator_id: true, moderator_name: true }
  });
  return row ? { id: row.moderator_id, name: row.moderator_name ?? "Модератор" } : null;
}

export class ShipmentAssignError extends Error {}

/**
 * An admin says who shipped the releases. A release already in a report moves to that person; one accepted
 * earlier is added under the day it was accepted. Without `moderatorId` it leaves the report and is
 * nobody's again. Returns how many were written.
 */
export async function assignShipments(
  prisma: PrismaClient,
  params: { moderatorId: string | null; releaseIds?: string[]; shipmentId?: string }
): Promise<number> {
  if (params.moderatorId === null) {
    const removed = await prisma.moderation_shipments.deleteMany({
      where: params.shipmentId ? { id: params.shipmentId } : { release_id: { in: params.releaseIds ?? [] }, is_edit: false }
    });
    return removed.count;
  }
  const moderator = (await listShippers(prisma)).find((person) => person.id === params.moderatorId);
  if (!moderator) throw new ShipmentAssignError("Такого модератора нет. Обновите страницу.");
  const user = await prisma.user.findUnique({ where: { id: moderator.id }, select: { name: true } });
  const owner = { moderator_id: moderator.id, moderator_name: user?.name.slice(0, 160) ?? null };

  if (params.shipmentId) {
    const moved = await prisma.moderation_shipments.updateMany({ where: { id: params.shipmentId }, data: owner });
    if (moved.count === 0) throw new ShipmentAssignError("Запись не найдена. Обновите страницу.");
    return moved.count;
  }

  const ids = [...new Set(params.releaseIds ?? [])];
  const decisions = await loadReleaseDecisionDates(prisma, ids);
  return prisma.$transaction(async (tx) => {
    // Two admins (or two tabs) marking at once must not add the same release twice.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('moderation_shipments'))`;
    const [releases, existing] = await Promise.all([
      tx.release.findMany({ where: { id: { in: ids }, status: "approved" }, select: { id: true, title: true, performer: true, status: true, roles: true } }),
      tx.moderation_shipments.findMany({ where: { release_id: { in: ids }, is_edit: false }, select: { release_id: true } })
    ]);
    const known = new Set(existing.map((row) => row.release_id));
    const added = releases
      .filter((release) => !known.has(release.id))
      .map((release) => {
        const at = decisions.get(release.id)?.approvedAt ?? readReleaseTimeline(release.roles).approvedAt;
        if (!at) throw new ShipmentAssignError(`Не сохранилась дата принятия релиза «${release.title}», в отчёт его не добавить.`);
        return {
          ...buildShipment({ release, releaseId: release.id, merged: false }),
          ...owner,
          is_edit: false,
          shipped_at: at
        };
      });
    if (known.size) await tx.moderation_shipments.updateMany({ where: { release_id: { in: [...known] }, is_edit: false }, data: owner });
    if (added.length) await tx.moderation_shipments.createMany({ data: added });
    if (known.size + added.length === 0) throw new ShipmentAssignError("Отметить можно только принятый релиз.");
    return known.size + added.length;
  });
}

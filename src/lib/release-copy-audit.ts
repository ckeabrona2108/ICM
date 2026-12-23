import type { PrismaClient } from "@prisma/client";

import { createAdminLog } from "@/lib/admin-log-service";
import { normalizeAnalyticsUpc } from "@/lib/analytics-upc";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { getReleaseDeletionState, isReleaseCopyClosed, withReleaseDeletionApproved } from "@/lib/release-deletion-state";
import { withoutReleaseModerationClaim } from "@/lib/release-moderation-claim";
import { RELEASE_COPY_SOURCE_KEY } from "@/lib/release-resubmission";

/**
 * Admin check for duplicate releases. Edits of an approved release are separate copies that are
 * merged into the original on approval; anything that slipped past that (a copy approved on its
 * own, two live releases with one UPC, a copy left half-done) can split or misdirect royalties.
 * Read-only except for hiding a copy, which "Восстановить релиз" undoes.
 */

export type ReleaseCopyIssueKind = "approved_copy" | "shared_upc" | "stuck_copy" | "money_on_closed";

export interface AuditRelease {
  id: string;
  userId: string;
  userLabel: string;
  title: string;
  upc: string | null;
  /** Lifecycle as the cabinet shows it: approved, moderation, draft, changes_required… */
  lifecycle: string | null;
  closed: boolean;
  copyOfReleaseId: string | null;
  createdAt: string | null;
  approvedAt: string | null;
}

export interface FinanceOnRelease {
  rows: number;
  amount: number;
}

export interface ReleaseCopyIssueRelease {
  id: string;
  title: string;
  userLabel: string;
  upc: string | null;
  lifecycle: string | null;
  closed: boolean;
  /** The release to keep: the original, or the oldest live one of a UPC. */
  primary: boolean;
  canHide: boolean;
  finance: FinanceOnRelease | null;
}

export interface ReleaseCopyIssue {
  kind: ReleaseCopyIssueKind;
  key: string;
  releases: ReleaseCopyIssueRelease[];
}

/** An unsent or returned copy older than this is treated as abandoned. */
export const STUCK_COPY_DAYS = 30;

const OPEN_COPY_LIFECYCLES = new Set(["draft", "changes_required"]);

function time(value: string | null): number {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function buildReleaseCopyIssues(
  releases: readonly AuditRelease[],
  finance: ReadonlyMap<string, FinanceOnRelease>,
  now: Date = new Date()
): ReleaseCopyIssue[] {
  const byId = new Map(releases.map((release) => [release.id, release]));
  const issues: ReleaseCopyIssue[] = [];
  const pairedInCopyIssue = new Set<string>();
  const entry = (release: AuditRelease, flags: { primary: boolean; canHide: boolean }): ReleaseCopyIssueRelease => ({
    id: release.id,
    title: release.title,
    userLabel: release.userLabel,
    upc: release.upc,
    lifecycle: release.lifecycle,
    closed: release.closed,
    primary: flags.primary,
    canHide: flags.canHide && !release.closed,
    finance: finance.get(release.id) ?? null
  });

  for (const copy of releases) {
    if (!copy.copyOfReleaseId || copy.closed) continue;
    const source = byId.get(copy.copyOfReleaseId);
    if (!source || source.userId !== copy.userId) continue;

    if (copy.lifecycle === "approved" && !source.closed) {
      // Approved on its own instead of being merged: two live releases of one song.
      pairedInCopyIssue.add(`${source.id}:${copy.id}`);
      issues.push({
        kind: "approved_copy",
        key: `approved_copy:${copy.id}`,
        releases: [entry(source, { primary: true, canHide: false }), entry(copy, { primary: false, canHide: true })]
      });
      continue;
    }

    if (OPEN_COPY_LIFECYCLES.has(copy.lifecycle ?? "")) {
      const stale = time(source.approvedAt) > time(copy.createdAt) && time(copy.createdAt) > 0;
      const old = time(copy.createdAt) > 0 && now.getTime() - time(copy.createdAt) > STUCK_COPY_DAYS * 86_400_000;
      if (stale || old) {
        issues.push({
          kind: "stuck_copy",
          key: `stuck_copy:${copy.id}`,
          releases: [entry(source, { primary: true, canHide: false }), entry(copy, { primary: false, canHide: true })]
        });
      }
    }
  }

  // One UPC on several live releases: a report row can land on either of them.
  const byUpc = new Map<string, AuditRelease[]>();
  for (const release of releases) {
    if (release.closed) continue;
    const upc = normalizeAnalyticsUpc(release.upc ?? "");
    if (!upc) continue;
    byUpc.set(upc, [...(byUpc.get(upc) ?? []), release]);
  }
  for (const [upc, group] of byUpc) {
    if (group.length < 2) continue;
    if (group.length === 2 && (pairedInCopyIssue.has(`${group[0].id}:${group[1].id}`) || pairedInCopyIssue.has(`${group[1].id}:${group[0].id}`))) {
      continue;
    }
    // The oldest approved one is the release royalties have been going to.
    const sorted = [...group].sort(
      (a, b) =>
        Number(b.lifecycle === "approved") - Number(a.lifecycle === "approved") ||
        (time(a.approvedAt) || Number.MAX_SAFE_INTEGER) - (time(b.approvedAt) || Number.MAX_SAFE_INTEGER) ||
        time(a.createdAt) - time(b.createdAt)
    );
    issues.push({
      kind: "shared_upc",
      key: `shared_upc:${upc}`,
      releases: sorted.map((release, index) => entry(release, { primary: index === 0, canHide: index > 0 }))
    });
  }

  // Money already booked to a hidden or merged copy: new reports skip it, old rows stay with the same artist.
  for (const release of releases) {
    if (!release.closed) continue;
    const money = finance.get(release.id);
    if (!money || money.rows === 0) continue;
    const upc = normalizeAnalyticsUpc(release.upc ?? "");
    const live =
      (release.copyOfReleaseId ? byId.get(release.copyOfReleaseId) : undefined) ??
      (upc ? byUpc.get(upc)?.[0] : undefined);
    issues.push({
      kind: "money_on_closed",
      key: `money_on_closed:${release.id}`,
      releases: [
        entry(release, { primary: false, canHide: false }),
        ...(live && !live.closed ? [entry(live, { primary: true, canHide: false })] : [])
      ]
    });
  }

  const order: Record<ReleaseCopyIssueKind, number> = { approved_copy: 0, shared_upc: 1, money_on_closed: 2, stuck_copy: 3 };
  return issues.sort((a, b) => order[a.kind] - order[b.kind]);
}

type SlimRow = {
  id: string;
  copy_of: string | null;
  merged: string | null;
  moved: string | null;
  deletion: string | null;
  created_at: string | null;
  approved_at: string | null;
};

export async function loadReleaseCopyAudit(prisma: PrismaClient, now: Date = new Date()): Promise<ReleaseCopyIssue[]> {
  // Only the keys the check needs: the full roles (the artist's whole form) of every release are heavy.
  const [releases, slim] = await Promise.all([
    prisma.release.findMany({
      select: {
        id: true,
        userId: true,
        title: true,
        upc: true,
        status: true,
        user: { select: { name: true, email: true } }
      }
    }),
    prisma.$queryRaw<SlimRow[]>`
      SELECT id::text AS id,
        roles->>${RELEASE_COPY_SOURCE_KEY} AS copy_of,
        roles->>'mergedIntoReleaseId' AS merged,
        roles->>'paymentMovedToReleaseId' AS moved,
        roles->'deletionRequest'->>'status' AS deletion,
        roles->'timeline'->>'createdAt' AS created_at,
        roles->'timeline'->>'approvedAt' AS approved_at
      FROM icecream.release`
  ]);
  const slimById = new Map(slim.map((row) => [row.id, row]));

  // The cabinet lifecycle needs the full roles: read them only for copies and their originals.
  const copyIds = slim.filter((row) => row.copy_of).flatMap((row) => [row.id, row.copy_of as string]);
  const withRoles = copyIds.length
    ? await prisma.release.findMany({ where: { id: { in: [...new Set(copyIds)] } }, select: { id: true, status: true, roles: true } })
    : [];
  const lifecycleById = new Map(withRoles.map((release) => [release.id, getReleaseLifecycleStatus(release.status, release.roles)]));

  const audit: AuditRelease[] = releases.map((release) => {
    const row = slimById.get(release.id);
    const roles = {
      mergedIntoReleaseId: row?.merged ?? undefined,
      paymentMovedToReleaseId: row?.moved ?? undefined,
      deletionRequest: row?.deletion ? { status: row.deletion } : undefined
    };
    return {
      id: release.id,
      userId: release.userId,
      userLabel: release.user?.name?.trim() || release.user?.email || "—",
      title: release.title || "Без названия",
      upc: release.upc,
      lifecycle: lifecycleById.get(release.id) ?? getReleaseLifecycleStatus(release.status, null),
      closed: isReleaseCopyClosed(roles),
      copyOfReleaseId: row?.copy_of ?? null,
      createdAt: row?.created_at ?? null,
      approvedAt: row?.approved_at ?? null
    };
  });

  const closedIds = audit.filter((release) => release.closed).map((release) => release.id);
  const money = closedIds.length
    ? await prisma.financial_import_rows.groupBy({
        by: ["matched_release_id"],
        where: { matched_release_id: { in: closedIds }, import: { status: "CONFIRMED" } },
        _count: { _all: true },
        _sum: { gross_amount: true }
      })
    : [];
  const finance = new Map<string, FinanceOnRelease>(
    money
      .filter((item) => item.matched_release_id)
      .map((item) => [
        item.matched_release_id as string,
        { rows: item._count._all, amount: Number(item._sum.gross_amount ?? 0) }
      ])
  );

  return buildReleaseCopyIssues(audit, finance, now);
}

/** Hides a duplicate the same way an approved deletion does; "Восстановить релиз" brings it back. */
export async function hideReleaseCopy(params: {
  prisma: PrismaClient;
  adminId: string;
  releaseId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const release = await params.prisma.release.findUnique({
    where: { id: params.releaseId },
    select: { id: true, title: true, roles: true }
  });
  if (!release) return { ok: false, error: "Релиз не найден." };
  if (getReleaseDeletionState(release.roles)?.status === "deleted") return { ok: true };

  const roles = withReleaseDeletionApproved(withoutReleaseModerationClaim(release.roles), {
    adminId: params.adminId
  }) as Record<string, unknown>;
  roles.deletionRequest = {
    ...((roles.deletionRequest as Record<string, unknown> | undefined) ?? {}),
    comment: "Скрыт как дубликат в проверке копий."
  };
  await params.prisma.release.update({ where: { id: release.id }, data: { roles: roles as never } });
  await createAdminLog(params.prisma, {
    adminId: params.adminId,
    action: "release_copy_hidden",
    targetType: "release",
    targetId: release.id,
    comment: `Скрыт дубликат «${release.title}»`
  });
  return { ok: true };
}

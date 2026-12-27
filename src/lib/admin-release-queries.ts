import { describePendingExtrasSupplement } from "@/lib/release-extras-supplement";
import { isReleaseAwaitingPayment } from "@/lib/release-awaiting-payment";
import { getActiveReleaseModerationClaim, type ReleaseModerationClaim } from "@/lib/release-moderation-claim";
import { describeGuts } from "@/lib/gut/codes";
import { prisma } from "@/lib/prisma";
import type { AdminReleaseDetails, AdminReleaseStatus } from "@/lib/admin-data";
import { getReleasePriorityFromRoles } from "@/lib/release-priority";
import { listActivePartnerBrands, partnersFirst } from "@/lib/partner-account";
import { getReleasePaymentDisplayFromRoles } from "@/lib/release-quota";
import {
  getReleaseLifecycleStatus,
  shouldTreatReleaseAsApproved
} from "@/lib/release-counts";
import { buildReleaseCoverCandidateUrls } from "@/lib/release-cover";
import { getReleaseDeletionState } from "@/lib/release-deletion-state";
import {
  formatMoscowDateTime,
  isMergedResubmissionCopy,
  loadReleaseDecisionDates,
  readReleaseTimeline
} from "@/lib/release-timeline";
import { getReleaseResubmission, readReleaseUpc } from "@/lib/release-resubmission";
import {
  RELEASE_CHANGE_AREAS,
  readReleaseChangeRequest,
  type ReleaseChangeArea
} from "@/lib/release-copy-changes";
import { readReleaseDelivery, shortList } from "@/lib/release-delivery";

function readAreaList(value: unknown): ReleaseChangeArea[] {
  if (!Array.isArray(value)) return [];
  return RELEASE_CHANGE_AREAS.filter((area) => value.includes(area));
}

/** Short "what changed" for the moderation list: stored at submit, or the artist's marks. */
function readCopyChangeSummary(roles: unknown): { changeAreas?: ReleaseChangeArea[]; unmarkedAreas?: ReleaseChangeArea[] } {
  const root = roles && typeof roles === "object" && !Array.isArray(roles) ? (roles as Record<string, unknown>) : {};
  const stored = root.copyChanges && typeof root.copyChanges === "object" ? (root.copyChanges as Record<string, unknown>) : null;
  const changeAreas = stored ? readAreaList(stored.areas) : readReleaseChangeRequest(root.submissionData)?.areas ?? [];
  const unmarkedAreas = stored ? readAreaList(stored.unmarkedAreas) : [];
  return {
    ...(changeAreas.length > 0 ? { changeAreas } : {}),
    ...(unmarkedAreas.length > 0 ? { unmarkedAreas } : {})
  };
}

function toModerationClaim(claim: ReleaseModerationClaim | null): AdminReleaseDetails["moderationClaim"] {
  if (!claim) return null;
  return { adminId: claim.adminId, adminName: claim.adminName, claimedAt: formatMoscowDateTime(claim.claimedAt) };
}

export type AdminReleaseStatusFilter =
  | "moderation"
  | "awaiting_payment"
  | "pending_verification"
  | "deletion_requests"
  | "all"
  | "approved"
  | "rejected"
  | "gut_waiting";

function formatDate(value: Date): string {
  const dd = String(value.getUTCDate()).padStart(2, "0");
  const mm = String(value.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = value.getUTCFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

export function toAdminStatus(status: string, roles?: unknown): AdminReleaseStatus {
  const lifecycle = getReleaseLifecycleStatus(status, roles);
  if (lifecycle === "approved" || lifecycle === "archived") return "approved";
  if (lifecycle === "changes_required") return "changes_required";
  if (lifecycle === "draft") return "draft";
  if (lifecycle === "pending_verification") return "pending_verification";
  return "moderation";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized || null;
}

function resolveReleaseUpc(source: { upc: string | null; roles: unknown }): string | null {
  const explicitUpc = source.upc?.trim() || null;
  if (explicitUpc) return explicitUpc;
  const root = asRecord(source.roles);
  const submission = root ? asRecord(root.submissionData) : null;
  return (
    asString(submission?.upc) ??
    asString(root?.upc) ??
    asString(root?.releaseUpc) ??
    asString(root?.release_upc) ??
    null
  );
}

function isAcceptedForAdminView(source: {
  status: string;
  confirmed: boolean;
  upc: string | null;
  roles: unknown;
}): boolean {
  return shouldTreatReleaseAsApproved({
    status: source.status,
    confirmed: source.confirmed,
    upc: source.upc,
    roles: source.roles
  });
}

function isActuallyOnModeration(source: {
  status: string;
  confirmed: boolean;
  roles: unknown;
}): boolean {
  const lifecycle = getReleaseLifecycleStatus(source.status, source.roles);
  return lifecycle === "moderation" || lifecycle === "pending_verification";
}

/** Whether a release belongs to a tab of the admin releases page. */
export function matchStatus(source: {
  status: string;
  confirmed: boolean;
  upc: string | null;
  roles: unknown;
}, filter: AdminReleaseStatusFilter): boolean {
  if (filter === "all") return true;

  // Hidden releases leave every working queue and stay visible only in "all".
  const deletionState = getReleaseDeletionState(source.roles);
  if (deletionState?.status === "deleted") return false;
  if (filter === "deletion_requests") return deletionState?.status === "requested";

  const status = source.status;
  const accepted = isAcceptedForAdminView(source);

  if (filter === "approved") return accepted;
  if (filter === "rejected") return status === "rejected";
  if (filter === "pending_verification") return status === "pending_verification";
  // Sent but not paid yet: not a moderator's work until the payment arrives.
  const awaitingPayment = isReleaseAwaitingPayment(source);
  if (filter === "awaiting_payment") return awaitingPayment;
  // Did not pass: sent back, rejected or withdrawn. That it holds a GUT code is checked in getAdminReleases.
  if (filter === "gut_waiting") return !accepted && !awaitingPayment && !isActuallyOnModeration(source);
  return isActuallyOnModeration(source) && !awaitingPayment;
}

export function resolveAdminReleaseCoverUrl(input: {
  sourceCoverUrl: string;
  submissionCover: string;
}): string {
  const submissionCover = input.submissionCover.trim();
  if (submissionCover) return submissionCover;
  const sourceCoverUrl = input.sourceCoverUrl.trim();
  return sourceCoverUrl || "/hero/drop.png";
}

function emptyTrack(id: string): AdminReleaseDetails["tracks"][number] {
  return {
    id,
    title: "",
    subtitle: "",
    isrc: "",
    partnerCode: "",
    artists: "",
    feat: "",
    musicAuthor: "",
    lyricsAuthor: "",
    copyright: "",
    neighboringRights: "",
    language: "",
    explicit: false,
    live: false,
    cover: false,
    remix: false,
    instrumental: false,
    prereleaseStart: "",
    instantGratification: "",
    focusTrack: false
  };
}


export function isAdminReleaseHidden(roles: unknown): boolean {
  return getReleaseDeletionState(roles)?.status === "deleted";
}

function unique(values: string[]) {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

type HeldGuts = NonNullable<AdminReleaseDetails["gut"]>;

/** GUT codes by release, the ones still standing on its tracks. */
async function loadHeldGuts(): Promise<Map<string, HeldGuts>> {
  // The register itself asks this file for statuses, so it is loaded only when needed.
  const { isGutTableMissing, listGutCodes, reconcileGutCodes } = await import("@/lib/gut/registry");
  const held = new Map<string, HeldGuts>();
  try {
    await reconcileGutCodes(prisma, { full: true });
  } catch (error) {
    // The codes as they were a minute ago are still worth showing.
    if (!isGutTableMissing(error)) console.error("[admin/releases] gut refresh failed", error);
  }
  try {
    const numbers = new Map<string, number[]>();
    for (const row of await listGutCodes(prisma)) {
      if (!row.linked || !row.releaseId) continue;
      numbers.set(row.releaseId, [...(numbers.get(row.releaseId) ?? []), row.number]);
      const before = held.get(row.releaseId);
      const terms = [before?.freeAt, row.freeAt].filter((value): value is string => Boolean(value)).sort();
      held.set(row.releaseId, {
        codes: "",
        freeAt: terms[0] ?? null,
        free: Boolean(before?.free) || row.status === "free",
        inZvonko: (before?.inZvonko ?? true) && row.inZvonko
      });
    }
    for (const [id, gut] of held) gut.codes = describeGuts(numbers.get(id) ?? []);
  } catch (error) {
    if (!isGutTableMissing(error)) throw error;
  }
  return held;
}

/** The number that is given away soonest comes first, the ones kept for good last. */
export function sortByGutTerm<T extends { gut?: AdminReleaseDetails["gut"] }>(releases: T[]): T[] {
  const term = (release: T) => (release.gut?.free ? "" : (release.gut?.freeAt ?? "9999"));
  return [...releases].sort((left, right) => term(left).localeCompare(term(right)));
}

export async function getAdminReleases(filter: AdminReleaseStatusFilter): Promise<AdminReleaseDetails[]> {
  const heldGuts = filter === "gut_waiting" ? await loadHeldGuts() : null;
  if (heldGuts?.size === 0) return [];
  const releases = await prisma.release.findMany({
    ...(heldGuts ? { where: { id: { in: [...heldGuts.keys()] } } } : {}),
    select: {
      id: true,
      title: true,
      subtitle: true,
      genre: true,
      date: true,
      startDate: true,
      preorderDate: true,
      status: true,
      confirmed: true,
      labelName: true,
      preview: true,
      performer: true,
      roles: true,
      upc: true,
      language: true,
      type: true,
      feat: true,
      earlyStartInRussia: true,
      realTimeDelivery: true,
      yandexSoonNewRelease: true,
      rejectReason: true,
      moderatorComment: true,
      userId: true,
      moderationStartedAt: true,
      user: {
        select: {
          name: true,
          email: true,
          isAdmin: true
        }
      },
      track: {
        select: {
          id: true,
          title: true,
          subtitle: true,
          isrc: true,
          partner_code: true,
          language: true,
          explicit: true,
          live: true,
          cover: true,
          remix: true,
          instrumental: true,
          preview_start: true,
          focus: true
        },
        orderBy: { index: "asc" }
      }
    },
    orderBy: { date: "desc" }
  });

  // Approved paid releases by artist + UPC: a copy re-sent with the same UPC is a repeat moderation.
  const paidReleaseByUserUpc = new Map<string, { id: string; title: string }>();
  for (const release of releases) {
    const upc = release.confirmed ? readReleaseUpc(release) : null;
    if (!upc || !isAcceptedForAdminView({ ...release, upc })) continue;
    paidReleaseByUserUpc.set(`${release.userId}:${upc}`, { id: release.id, title: release.title });
  }

  const decisionDates = await loadReleaseDecisionDates(
    prisma,
    releases.map((release) => release.id)
  );

  const mapped = await Promise.all(
    releases
      // A resubmitted copy merged into its original lives on as the original: listing it too duplicates the release.
      .filter((release) => !isMergedResubmissionCopy(release.roles))
      .filter((release) => {
      const resolvedUpc = resolveReleaseUpc({
        upc: release.upc,
        roles: release.roles
      });
      return matchStatus(
        {
          status: release.status,
          confirmed: release.confirmed,
          upc: resolvedUpc,
          roles: release.roles
        },
        filter
      );
    })
        .map(async (source) => {
      const resolvedUpc = resolveReleaseUpc({
        upc: source.upc,
        roles: source.roles
      });
      const accepted = isAcceptedForAdminView({
        status: source.status,
        confirmed: source.confirmed,
        upc: resolvedUpc,
        roles: source.roles
      });
      const tracks = source.track.length
        ? source.track.map((item) => ({
            id: item.id,
            title: item.title,
            subtitle: item.subtitle ?? "",
            isrc: item.isrc ?? "",
            partnerCode: item.partner_code ?? "",
            artists: source.performer ?? "",
            feat: source.feat ?? "",
            musicAuthor: "",
            lyricsAuthor: "",
            copyright: "",
            neighboringRights: "",
            language: item.language,
            explicit: item.explicit,
            live: item.live,
            cover: item.cover,
            remix: item.remix,
            instrumental: item.instrumental,
            prereleaseStart: item.preview_start,
            instantGratification: "",
            focusTrack: item.focus
          }))
        : [emptyTrack(`${source.id}-track`)];

      // The list must not probe storage for every cover: with hundreds of releases that took
      // tens of seconds and the "All" tab timed out. It sends the likely URLs instead; the card
      // tries them in turn and asks /api/admin/releases/[id]/cover only when none of them loads.
      const coverCandidates = unique([
        ...buildReleaseCoverCandidateUrls({
          id: source.id,
          preview: source.preview,
          roles: source.roles,
          userId: source.userId,
          title: source.title
        }),
        ...(source.preview
          ? buildReleaseCoverCandidateUrls({ id: source.id, preview: source.preview, roles: {}, userId: source.userId, title: source.title })
          : [])
      ]);
      const resolvedCover = { url: coverCandidates[0] ?? null, storageKey: null, candidateUrls: coverCandidates };
      const deletionState = getReleaseDeletionState(source.roles);
      const timeline = readReleaseTimeline(source.roles, {
        moderationStartedAt: source.moderationStartedAt,
        decisions: decisionDates.get(source.id)
      });
      const delivery = readReleaseDelivery((source.roles as { submissionData?: unknown } | null)?.submissionData);
      const onModeration = isActuallyOnModeration(source);
      const resubmissionMarker = getReleaseResubmission(source.roles);
      const predecessor = resolvedUpc ? paidReleaseByUserUpc.get(`${source.userId}:${resolvedUpc}`) : undefined;
      const sourceRelease = predecessor && predecessor.id !== source.id ? predecessor : null;
      const resubmission = onModeration && (resubmissionMarker || sourceRelease)
        ? {
            sourceReleaseId: resubmissionMarker?.sourceReleaseId ?? sourceRelease?.id,
            sourceReleaseTitle: sourceRelease?.title,
            ...readCopyChangeSummary(source.roles)
          }
        : null;
      // An edited copy with added extras is not "paid earlier" until the supplement is paid.
      const supplementLabel = describePendingExtrasSupplement(source.roles, Boolean(source.confirmed));
      const paidEarlier = !source.confirmed && Boolean(resubmission?.sourceReleaseId) && !supplementLabel;
      const paid = Boolean(source.confirmed) || paidEarlier;
      const paymentDisplay = source.confirmed
        ? getReleasePaymentDisplayFromRoles(source.roles)
        : null;

      return {
        id: source.id,
        role: source.user.isAdmin ? "label" : "artist",
        title: source.title,
        subtitle: source.subtitle ?? "",
        coverUrl: resolvedCover.url ?? "",
        coverStorageKey: resolvedCover.storageKey,
        coverUrlCandidates: resolvedCover.candidateUrls,
        label: source.labelName ?? "ICECREAMMUSIC",
        upc: resolvedUpc ?? "",
        preorderDate: formatDate(source.preorderDate),
        releaseDate: formatDate(source.date),
        startDate: formatDate(source.startDate),
        territories: delivery.territories.short,
        territoriesCount: delivery.territories.countries.length,
        platformsCount: delivery.platforms.count,
        platformsLabel: delivery.platforms.label,
        platformsExcluded: shortList(delivery.platforms.excluded),
        coverAi: delivery.coverAi,
        newArtists: delivery.artistCards.filter((card) => card.state === "new").map((card) => card.name).join(", "),
        genre: source.genre,
        status: accepted ? "approved" : toAdminStatus(source.status, source.roles),
        owner: { id: source.userId, name: source.user.name, email: source.user.email },
        createdAt: formatMoscowDateTime(timeline.createdAt) || undefined,
        submittedAt: formatMoscowDateTime(timeline.submittedAt) || undefined,
        approvedAt: accepted ? formatMoscowDateTime(timeline.approvedAt) || undefined : undefined,
        rejectedAt:
          source.status === "rejected"
            ? formatMoscowDateTime(timeline.rejectedAt ?? timeline.changesRequestedAt) || undefined
            : undefined,
        rejectionReason: source.rejectReason ?? undefined,
        moderationComment: source.moderatorComment ?? undefined,
        moderationRemarks: undefined,
        moderationReturnedAt: undefined,
        priority: getReleasePriorityFromRoles(source.roles),
        deletionStatus: deletionState?.status,
        deletionRequestedAt: deletionState?.requestedAt,
        deletionComment: deletionState?.comment,
        hidden: deletionState?.status === "deleted",
        resubmission,
        moderationClaim: toModerationClaim(getActiveReleaseModerationClaim(source.status, source.roles)),
        paid,
        paymentKind: paid ? paymentDisplay?.kind ?? "paid" : "unpaid",
        paymentLabel: paidEarlier
          ? "Оплачен ранее"
          : source.confirmed
          ? paymentDisplay?.label ?? "Оплачен/Подтверждён"
          : supplementLabel ?? (onModeration ? "Ждёт оплаты" : "Не оплачен/Не подтверждён"),
        paymentUsage: null,
        gut: heldGuts?.get(source.id),
        paymentPlan: paymentDisplay?.usage?.plan ?? null,
        metadataLanguage: source.language,
        releaseType: source.type,
        artists: source.performer ?? "",
        feat: source.feat ?? "",
        countryStartEarly: Boolean(source.earlyStartInRussia),
        realTimeDelivery: Boolean(source.realTimeDelivery),
        yandexDate: source.yandexSoonNewRelease ? formatDate(source.yandexSoonNewRelease) : "",
        previewUrl: resolvedCover.url ?? "",
        tracks
      } satisfies AdminReleaseDetails;
    })
  );

  if (heldGuts) return sortByGutTerm(mapped);

  // Partners have priority moderation: their releases are marked and lead the queue.
  const partnerBrands = await listActivePartnerBrands(prisma).catch(() => new Map<string, string>());
  if (partnerBrands.size === 0) return mapped;
  const withBrand = mapped.map((release) => ({
    ...release,
    partnerBrand: release.owner ? partnerBrands.get(release.owner.id) ?? null : null
  }));
  return filter === "moderation" ? partnersFirst(withBrand, (release) => Boolean(release.partnerBrand)) : withBrand;
}

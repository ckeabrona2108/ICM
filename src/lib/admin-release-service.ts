import { IMPRINT_DENIED, readPublishedReleaseLabel, resolveReleaseImprint } from "@/lib/release-imprint";
import { onPlatformReleaseModerated } from "@/lib/partner-platform-webhooks";
import {
  countReleaseExtras,
  describePendingExtrasSupplement,
  readPendingExtrasSupplement,
  withExtrasSupplementWaived,
  withPaidExtras
} from "@/lib/release-extras-supplement";
import { RELEASE_PRICING_TRACK_SELECT } from "@/lib/release-pricing";
import type { Prisma, PrismaClient, verification_status } from "@prisma/client";
import { z } from "zod";
import { getReleaseLifecycleStatus, withReleaseLifecycleState } from "@/lib/release-counts";
import { sendReleaseDecisionEmail } from "@/lib/user-event-email";
import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import { buildReleaseApprovedVkMessage, buildSnippetStudioHref } from "@/lib/vk-messages";
import type { ModerationRemark } from "@/lib/cabinet-types";
import { withReleaseDeletionApproved } from "@/lib/release-deletion-state";
import { readReleaseTimeline, withReleaseTimelineStamp } from "@/lib/release-timeline";
import { directVideoShotToKeep, withSubmissionVideoShot } from "@/lib/video-shot-attach";
import { createAdminLog } from "@/lib/admin-log-service";
import { recordShipment } from "@/lib/moderation-report";
import { isReleaseAwaitingPayment } from "@/lib/release-awaiting-payment";
import {
  getActiveReleaseModerationClaim,
  RELEASE_MODERATION_CLAIM_KEY,
  withReleaseModerationClaim,
  withoutReleaseModerationClaim,
  type ReleaseModerationClaim
} from "@/lib/release-moderation-claim";
import { markFreeReleaseConsumed } from "@/lib/free-release";
import { notifyArtistPromoOpen } from "@/lib/promo-notifications";
import {
  findPaidPredecessorRelease,
  readReleaseCopySourceId,
  readReleaseUpc,
  getReleaseResubmission
} from "@/lib/release-resubmission";
import { notifyAppBotReleaseApproved } from "@/lib/telegram-app-bot-notify";
import { queueLegacySync } from "@/lib/legacy/sync";
import { isModerationStaff } from "@/lib/staff-role";

export const upcSchema = z
  .string()
  .trim()
  .regex(/^\d{12,14}$/u, "UPC должен содержать 12-14 цифр.");

export const rejectReleaseSchema = z.object({
  reason: z.string().trim().min(3, "Причина отклонения обязательна.").max(2000)
});

export function canManageReleases(role: string | null | undefined): boolean {
  return isModerationStaff(role);
}

export async function canManageReleasesSession(params: {
  prisma: PrismaClient;
  userId: string | null | undefined;
  role: string | null | undefined;
}): Promise<boolean> {
  if (canManageReleases(params.role)) return true;

  const userId = params.userId?.trim();
  if (!userId) return false;

  const user = await params.prisma.user.findUnique({
    where: { id: userId },
    select: { isAdmin: true }
  });

  return user?.isAdmin === true;
}

function canApproveReleaseStatus(status: verification_status): boolean {
  return status === "moderating" || status === "rejected" || status === "approved";
}

export function canRejectRelease(status: string, roles?: unknown): boolean {
  return getReleaseLifecycleStatus(status, roles) === "moderation";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function normalizeModerationRemarks(remarks: ModerationRemark[] | undefined): ModerationRemark[] | undefined {
  if (!remarks?.length) return undefined;

  const normalized = remarks
    .map((remark) => ({
      field: remark.field?.trim() ?? "",
      message: remark.message?.trim() ?? "",
      section: remark.section?.trim() || undefined
    }))
    .filter((remark) => remark.field.length > 0 && remark.message.length > 0);

  return normalized.length > 0 ? normalized : undefined;
}

function resetNeedsChangesFlags(roles: unknown): Prisma.InputJsonValue | undefined {
  const root = asRecord(roles);
  if (!root) return undefined;

  const next: Record<string, unknown> = { ...root };
  next.needsChanges = false;
  next.moderationStatus = "approved";
  next.rejectReason = null;
  next.rejectionReason = null;
  next.moderationComment = null;
  next.moderatorComment = null;
  next.moderationRemarks = null;
  next.moderationReturnedAt = null;
  next.lifecycleState = "approved";
  delete next.submittedToModeration;
  // The decision is made: the artist may act on the release again.
  delete next[RELEASE_MODERATION_CLAIM_KEY];

  const submission = asRecord(next.submissionData);
  if (submission) {
    next.submissionData = {
      ...submission,
      needsChanges: false,
      moderationStatus: "approved",
      rejectReason: null,
      rejectionReason: null,
      moderationComment: null,
      moderatorComment: null,
      moderationRemarks: null,
      moderationReturnedAt: null,
      lifecycleState: "approved"
    };
    delete (next.submissionData as Record<string, unknown>).submittedToModeration;
  }

  return next as Prisma.InputJsonValue;
}

export function withAdminReleaseChangesRequiredState(
  roles: unknown,
  reason: string,
  options?: {
    remarks?: ModerationRemark[];
    action?: "request_changes" | "reject";
    returnedAt?: string;
  }
): Record<string, unknown> {
  // The decision is made: the artist may act on the release again.
  const next = withReleaseLifecycleState(withoutReleaseModerationClaim(roles), "changes_required");
  const moderationRemarks = normalizeModerationRemarks(options?.remarks);
  const moderationReturnedAt = options?.returnedAt?.trim() || null;
  const moderationStatus = options?.action === "reject" ? "rejected" : "changes_required";

  next.needsChanges = true;
  next.moderationStatus = moderationStatus;
  next.rejectReason = reason;
  next.rejectionReason = reason;
  next.moderationComment = reason;
  next.moderatorComment = reason;
  next.moderationRemarks = moderationRemarks ?? null;
  next.moderationReturnedAt = moderationReturnedAt;

  const submission = asRecord(next.submissionData);
  if (submission) {
    next.submissionData = {
      ...submission,
      lifecycleState: "changes_required",
      submittedToModeration: false,
      needsChanges: true,
      moderationStatus,
      rejectReason: reason,
      rejectionReason: reason,
      moderationComment: reason,
      // `submissionData.moderatorComment` is the artist's own comment for the moderator (a wizard
      // field): the reason is not written there, or it comes back as the artist's comment.
      moderationRemarks: moderationRemarks ?? null,
      moderationReturnedAt
    };
  }

  return next;
}

/**
 * For each track of an approved copy, the id of the original's track it replaces (or null for a
 * new track). Royalties and analytics point to track ids, so tracks are paired by ISRC, then by
 * title, and only then by position — never purely by position, which would hand an old track's
 * id (and its royalty history) to a different song when tracks are reordered or removed.
 */
export function pairCopyTracksWithSource(
  copyTracks: ReadonlyArray<{ isrc?: string | null; title?: string | null }>,
  sourceTracks: ReadonlyArray<{ id: string; isrc?: string | null; title?: string | null }>
): Array<string | null> {
  const isrcKey = (value: string | null | undefined) => (value ?? "").replace(/[\s-]/gu, "").toUpperCase();
  const titleKey = (value: string | null | undefined) => (value ?? "").trim().toLowerCase().replace(/\s+/gu, " ");
  const used = new Set<string>();
  const result: Array<string | null> = copyTracks.map(() => null);
  const take = (index: number, match: (source: (typeof sourceTracks)[number]) => boolean) => {
    if (result[index]) return;
    const source = sourceTracks.find((candidate) => !used.has(candidate.id) && match(candidate));
    if (!source) return;
    used.add(source.id);
    result[index] = source.id;
  };
  copyTracks.forEach((track, index) => {
    const key = isrcKey(track.isrc);
    if (key) take(index, (source) => isrcKey(source.isrc) === key);
  });
  copyTracks.forEach((track, index) => {
    const key = titleKey(track.title);
    // A title match with a different ISRC is another recording, not the same track.
    if (key) take(index, (source) => titleKey(source.title) === key &&
      (!isrcKey(track.isrc) || !isrcKey(source.isrc) || isrcKey(track.isrc) === isrcKey(source.isrc)));
  });
  copyTracks.forEach((track, index) => {
    const source = sourceTracks[index];
    if (!source || used.has(source.id)) return;
    if (isrcKey(track.isrc) && isrcKey(source.isrc)) return;
    take(index, (candidate) => candidate.id === source.id);
  });
  return result;
}

/** Applies an approved copy of a release to its original, so the artist keeps one release.
 * The original keeps its id, tracks ids and payment; the copy is hidden, not deleted. */
async function mergeResubmittedCopyIntoSource(params: {
  prisma: PrismaClient;
  adminId: string;
  copyId: string;
  sourceId: string;
  upc: string;
}): Promise<boolean> {
  const [copy, source] = await Promise.all([
    params.prisma.release.findUnique({
      where: { id: params.copyId },
      include: { track: { orderBy: { index: "asc" } } }
    }),
    params.prisma.release.findUnique({
      where: { id: params.sourceId },
      select: {
        id: true,
        userId: true,
        roles: true,
        track: {
          select: { id: true, isrc: true, title: true, partner_code: true, video_shot: true, video: true },
          orderBy: { index: "asc" }
        }
      }
    })
  ]);
  if (!copy || !source || copy.userId !== source.userId) return false;

  const copySubmission = asRecord(asRecord(copy.roles)?.submissionData);
  const sourceRoles: Record<string, unknown> = { ...(asRecord(source.roles) ?? {}) };
  if (copySubmission) {
    // The change request describes one moderation round, not the release itself.
    const submission: Record<string, unknown> = { ...copySubmission, upc: params.upc };
    delete submission.changeRequest;
    sourceRoles.submissionData = submission;
  }
  delete sourceRoles.resubmission;
  const pairedSourceIds = pairCopyTracksWithSource(copy.track, source.track);
  // A video shot added directly while this edit was open is not in the copy: it stays.
  const copyCreatedAt = readReleaseTimeline(copy.roles, { moderationStartedAt: null }).createdAt;
  const keptVideoShots = copy.track.map((track, index) =>
    directVideoShotToKeep({
      sourceRoles: source.roles,
      sourceTrack: source.track.find((item) => item.id === pairedSourceIds[index]),
      copyVideoShot: track.video_shot,
      copyCreatedAt
    })
  );
  const rolesWithShots = keptVideoShots.reduce<Record<string, unknown>>(
    (roles, file, index) => (file ? withSubmissionVideoShot(roles, index, file) : roles),
    sourceRoles
  );
  const mergedRoles = resetNeedsChangesFlags(rolesWithShots);

  const copyRoles = withReleaseDeletionApproved(withoutReleaseModerationClaim(copy.roles), {
    adminId: params.adminId
  }) as Record<string, unknown>;
  copyRoles.deletionRequest = {
    ...(asRecord(copyRoles.deletionRequest) ?? {}),
    comment: "Повторная модерация принята: изменения перенесены в исходный релиз."
  };
  copyRoles.mergedIntoReleaseId = source.id;

  await params.prisma.$transaction(async (tx) => {
    await tx.release.update({
      where: { id: source.id },
      data: {
        title: copy.title,
        subtitle: copy.subtitle,
        performer: copy.performer,
        feat: copy.feat,
        remixer: copy.remixer,
        genre: copy.genre,
        labelName: copy.labelName,
        preview: copy.preview,
        language: copy.language,
        date: copy.date,
        startDate: copy.startDate,
        preorderDate: copy.preorderDate,
        type: copy.type,
        platforms: copy.platforms ?? undefined,
        area: copy.area ?? undefined,
        earlyStartInRussia: copy.earlyStartInRussia,
        realTimeDelivery: copy.realTimeDelivery,
        yandexSoonNewRelease: copy.yandexSoonNewRelease,
        status: "approved",
        confirmed: true,
        upc: params.upc,
        rejectReason: null,
        moderatorComment: null,
        roles: withReleaseTimelineStamp(mergedRoles ?? rolesWithShots, "approvedAt") as Prisma.InputJsonValue
      }
    });

    // Tracks are updated in place to keep ids that reports and royalties point to.
    for (const [index, track] of copy.track.entries()) {
      const data = {
        title: track.title,
        subtitle: track.subtitle,
        isrc: track.isrc,
        partner_code: track.partner_code,
        roles: track.roles ?? undefined,
        preview_start: track.preview_start,
        instant_gratification_date: track.instant_gratification_date,
        focus: track.focus,
        explicit: track.explicit,
        live: track.live,
        cover: track.cover,
        remix: track.remix,
        instrumental: track.instrumental,
        language: track.language,
        text: track.text,
        track: track.track,
        text_sync: track.text_sync,
        ringtone: track.ringtone,
        video: track.video,
        author_rights: track.author_rights,
        video_shot: keptVideoShots[index]?.storageKey ?? track.video_shot,
        index: track.index
      };
      const existingTrackId = pairedSourceIds[index];
      if (existingTrackId) {
        // A copy sent without ISRC must not wipe the code the original track already has.
        const original = source.track.find((item) => item.id === existingTrackId);
        const sourceIsrc = original?.isrc ?? null;
        // The GUT code stays with the recording Zvonko already has.
        data.partner_code = original?.partner_code ?? data.partner_code;
        if (!(track.isrc ?? "").trim() && sourceIsrc) data.isrc = sourceIsrc;
        await tx.track.update({ where: { id: existingTrackId }, data });
      } else {
        await tx.track.create({ data: { ...data, releaseId: source.id } });
      }
    }
    const keptTrackIds = new Set(pairedSourceIds.filter((id): id is string => Boolean(id)));
    const extraTrackIds = source.track.filter((track) => !keptTrackIds.has(track.id)).map((track) => track.id);
    if (extraTrackIds.length > 0) {
      await tx.track.deleteMany({ where: { id: { in: extraTrackIds } } });
    }

    await tx.release.update({
      where: { id: copy.id },
      data: { roles: copyRoles as Prisma.InputJsonValue }
    });
  });

  return true;
}

/** UPC of the artist's approved release (column, else the one in the submitted form). */
export async function readApprovedReleaseUpc(
  prisma: Pick<PrismaClient, "release">,
  releaseId: string,
  userId: string
): Promise<string | null> {
  const source = await prisma.release.findFirst({ where: { id: releaseId, userId }, select: { upc: true, roles: true } });
  const upc = source ? readReleaseUpc(source) : null;
  return upc && upcSchema.safeParse(upc).success ? upc : null;
}

export async function approveReleaseByAdmin(params: {
  prisma: PrismaClient;
  adminId: string;
  releaseId: string;
  upc: string;
}) {
  const release = await params.prisma.release.findUnique({
    where: { id: params.releaseId },
    select: {
      id: true,
      title: true,
      performer: true,
      labelName: true,
      date: true,
      status: true,
      confirmed: true,
      roles: true,
      upc: true,
      userId: true,
      user: {
        select: {
          email: true,
          name: true
        }
      }
    }
  });

  if (!release) return null;

  // A copy of an approved release is merged into the original instead of becoming a duplicate.
  const sourceReleaseId =
    getReleaseResubmission(release.roles)?.sourceReleaseId ??
    (await findPaidPredecessorRelease(params.prisma, {
      userId: release.userId,
      releaseId: release.id,
      // Merged only into the release it was explicitly copied from: a matching UPC alone must not
      // overwrite another approved release of the artist.
      upc: null,
      sourceReleaseId: readReleaseCopySourceId(release.roles)
    }))?.id;
  // An edit of an approved release (a new cover, a typo) keeps the original's codes: the admin
  // just presses "Принять" and the UPC is taken from the original unless another one is typed.
  const sourceUpc = sourceReleaseId ? await readApprovedReleaseUpc(params.prisma, sourceReleaseId, release.userId) : null;
  const upcParsed = upcSchema.safeParse(params.upc.trim() || sourceUpc || "");
  if (!upcParsed.success) {
    return { releaseId: params.releaseId, error: upcParsed.error.issues[0]?.message ?? "UPC обязателен." } as const;
  }

  // The column alone is not enough: drafts and releases whose moderation the artist cancelled
  // keep `status = moderating`. Only a release actually waiting for review (or a re-approval of an
  // approved one) can be approved, so a stale admin page cannot approve a release being edited.
  const lifecycle = getReleaseLifecycleStatus(release.status, release.roles);
  if (!canApproveReleaseStatus(release.status) || (lifecycle !== "moderation" && lifecycle !== "approved")) {
    return { releaseId: params.releaseId, error: "STATUS_TRANSITION_NOT_ALLOWED" } as const;
  }
  if (lifecycle === "moderation") {
    // An imprint can be suspended while a release is waiting for review.
    const submitted = asRecord(asRecord(release.roles)?.submissionData)?.label;
    const publishedLabel = await readPublishedReleaseLabel(params.prisma, release.userId, { roles: release.roles });
    const label = await resolveReleaseImprint(release.userId, { label: submitted ?? release.labelName }, params.prisma, publishedLabel);
    if (!label || (release.labelName && release.labelName !== label)) {
      return { releaseId: params.releaseId, error: IMPRINT_DENIED } as const;
    }
  }
  // Extras added in an edit of a paid release must be paid (or marked paid by an admin) first.
  const supplementLabel = describePendingExtrasSupplement(release.roles, Boolean(release.confirmed));
  if (supplementLabel) {
    return {
      releaseId: params.releaseId,
      error: `${supplementLabel}. Примите релиз после оплаты или отметьте его оплаченным вручную.`
    } as const;
  }

  // Approval does not stand in for payment: an unpaid release is paid by the artist or marked
  // paid by an admin first. A copy of a paid release (`resubmission.sourceReleaseId`) is paid.
  if (!release.confirmed && !getReleaseResubmission(release.roles)?.sourceReleaseId) {
    return {
      releaseId: params.releaseId,
      error: "Релиз не оплачен. Примите его после оплаты или сначала отметьте оплаченным вручную."
    } as const;
  }

  const normalizedUpc = upcParsed.data;
  // A resubmitted copy of the artist's own release keeps the original UPC.
  const existingByUpc = await params.prisma.release.findFirst({
    where: { upc: normalizedUpc, id: { not: params.releaseId }, userId: { not: release.userId } },
    select: { id: true }
  });
  if (existingByUpc) {
    return { releaseId: params.releaseId, error: "UPC_ALREADY_EXISTS" } as const;
  }

  if (sourceReleaseId) {
    const merged = await mergeResubmittedCopyIntoSource({
      prisma: params.prisma,
      adminId: params.adminId,
      copyId: release.id,
      sourceId: sourceReleaseId,
      upc: normalizedUpc
    });
    if (merged) {
      await recordShipment(params.prisma, { release, releaseId: sourceReleaseId, merged: true, approvedBy: params.adminId });
      await deliverUserNotificationSafely(params.prisma, {
        id: `release-resubmission-approved-${release.id}`,
        userId: release.userId,
        kind: "release_approved",
        title: "Изменения релиза приняты",
        message: `Изменения релиза «${release.title ?? "Без названия"}» приняты и применены к опубликованному релизу.`,
        href: "/dashboard/releases",
        sendEmail: false,
        resetReadState: true
      });
      return {
        releaseId: sourceReleaseId,
        mergedFromReleaseId: release.id,
        userId: release.userId,
        releaseTitle: release.title ?? "Без названия"
      } as const;
    }
  }

  await params.prisma.release.update({
    where: { id: params.releaseId },
    data: {
      status: "approved",
      confirmed: true,
      upc: normalizedUpc,
      rejectReason: null,
      moderatorComment: null,
      roles: withReleaseTimelineStamp(resetNeedsChangesFlags(release.roles) ?? release.roles, "approvedAt") as Prisma.InputJsonValue
    }
  });
  // Pressing "Принять" on an already accepted release (a new UPC) is not another release.
  if (lifecycle === "moderation") {
    await recordShipment(params.prisma, { release, releaseId: release.id, merged: false, approvedBy: params.adminId });
  }
  await markFreeReleaseConsumed(params.prisma, params.releaseId);

  try {
    await sendReleaseDecisionEmail({
      to: release.user?.email,
      userName: release.user?.name,
      releaseTitle: release.title ?? "Без названия",
      approved: true
    });
  } catch (error) {
    console.error("[release-email] approve notification failed", {
      releaseId: params.releaseId,
      error
    });
  }

  await deliverUserNotificationSafely(params.prisma, {
    id: `release-approved-${release.id}`,
    userId: release.userId,
    kind: "release_approved",
    title: "Релиз принят",
    message: `Релиз «${release.title ?? "Без названия"}» принят. Загрузите 30-секундный фрагмент, чтобы попасть на витрину.`,
    href: `/dashboard/showcase?releaseId=${encodeURIComponent(release.id)}`,
    vkMessage: buildReleaseApprovedVkMessage(release.title),
    // Approval means the release goes out to the platforms: in VK the artist is offered a story snippet.
    vkHref: buildSnippetStudioHref(release.id),
    sendEmail: false,
    resetReadState: true
  });
  // Cabinet bot (Telegram Mini App): the cover with "Релиз принят!" and a confetti screen.
  await notifyAppBotReleaseApproved(params.prisma, { id: release.id, userId: release.userId });
  // Promo requests open with the approval: tell the artist until when pitching is still possible.
  await notifyArtistPromoOpen(params.prisma, release);
  // ICECREAMMUSIC LEGACY: approval may open achievements (off until LEGACY_ENABLED=1, never throws).
  queueLegacySync(params.prisma, "ARTIST", release.userId);
  // A partner platform release: the partner's site (webhook) and his artist hear it too.
  await onPlatformReleaseModerated(params.prisma, {
    roles: release.roles,
    releaseId: release.id,
    title: release.title ?? "Без названия",
    decision: "approved",
    upc: upcParsed.data
  });

  return {
    releaseId: params.releaseId,
    userId: release.userId,
    releaseTitle: release.title ?? "Без названия"
  } as const;
}

export async function rejectReleaseByAdmin(params: {
  prisma: PrismaClient;
  adminId: string;
  releaseId: string;
  reason: string;
  remarks?: ModerationRemark[];
  action?: "request_changes" | "reject";
}) {
  const parsed = rejectReleaseSchema.safeParse({ reason: params.reason });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid reason" };
  }

  const release = await params.prisma.release.findUnique({
    where: { id: params.releaseId },
    select: {
      id: true,
      title: true,
      status: true,
      roles: true,
      userId: true,
      user: {
        select: {
          email: true,
          name: true
        }
      }
    }
  });

  if (!release) return { ok: false as const, error: "Release not found" };
  if (!canRejectRelease(release.status, release.roles)) {
    return { ok: false as const, error: "Отклонение доступно только для релизов на модерации." };
  }

  const reason = parsed.data.reason;
  const moderationRemarks = normalizeModerationRemarks(params.remarks);
  const returnedAt = new Date().toISOString();
  await params.prisma.release.update({
    where: { id: params.releaseId },
    data: {
      status: "rejected",
      rejectReason: reason,
      moderatorComment: reason,
      roles: withAdminReleaseChangesRequiredState(
        withReleaseTimelineStamp(
          release.roles,
          params.action === "request_changes" ? "changesRequestedAt" : "rejectedAt",
          new Date(returnedAt)
        ),
        reason,
        {
          remarks: moderationRemarks,
          action: params.action,
          returnedAt
        }
      ) as Prisma.InputJsonValue
    }
  });

  try {
    await sendReleaseDecisionEmail({
      to: release.user?.email,
      userName: release.user?.name,
      releaseTitle: release.title ?? "Без названия",
      approved: false,
      reason
    });
  } catch (error) {
    console.error("[release-email] reject notification failed", {
      releaseId: params.releaseId,
      error
    });
  }

  await deliverUserNotificationSafely(params.prisma, {
    id: `release-rejected-${release.id}`,
    userId: release.userId,
    kind: "release_rejected",
    title: "Релиз отправлен на доработку",
    message: reason,
    href: "/dashboard/changes-required",
    sendEmail: false,
    resetReadState: true
  });
  await onPlatformReleaseModerated(params.prisma, {
    roles: release.roles,
    releaseId: release.id,
    title: release.title ?? "Без названия",
    decision: params.action === "request_changes" ? "changes_required" : "rejected",
    reason
  });

  return { ok: true as const, reason, remarks: moderationRemarks };
}

export async function deleteReleaseByAdmin(params: {
  prisma: PrismaClient;
  adminId: string;
  releaseId: string;
}) {
  const release = await params.prisma.release.findUnique({
    where: { id: params.releaseId },
    select: { id: true }
  });
  if (!release) return null;

  await params.prisma.release.delete({ where: { id: params.releaseId } });
  return { releaseId: params.releaseId };
}

export async function updateReleasePaymentStatusByAdmin(params: {
  prisma: PrismaClient;
  adminId: string;
  releaseId: string;
  paid: boolean;
  /**
   * "Без доплаты": the artist had paid for these extras before (e.g. the release was accepted
   * without its karaoke), so the pending supplement is waived and the release goes to moderation.
   */
  waiveSupplement?: boolean;
}) {
  const release = await params.prisma.release.findUnique({
    where: { id: params.releaseId },
    select: { id: true, confirmed: true, roles: true, track: { select: RELEASE_PRICING_TRACK_SELECT } }
  });
  if (!release) return null;

  if (params.waiveSupplement) {
    const pending = release.confirmed ? null : readPendingExtrasSupplement(release.roles);
    if (!pending) return { releaseId: params.releaseId, confirmed: Boolean(release.confirmed), waived: false } as const;
    const roles = withExtrasSupplementWaived((release.roles ?? {}) as Record<string, unknown>, {
      adminId: params.adminId,
      covered: countReleaseExtras(release.track ?? [])
    });
    await params.prisma.release.update({
      where: { id: params.releaseId },
      data: {
        confirmed: true,
        roles: withReleaseTimelineStamp(roles, "queuedAt") as Prisma.InputJsonValue
      }
    });
    await createAdminLog(params.prisma, {
      adminId: params.adminId,
      action: "release.extras_supplement_waived",
      targetType: "release",
      targetId: params.releaseId,
      oldValue: { amountRub: pending.amountRub, paid: pending.paid }
    });
    return { releaseId: params.releaseId, confirmed: true, waived: true } as const;
  }

  if (Boolean(release.confirmed) === params.paid) {
    return {
      releaseId: params.releaseId,
      confirmed: params.paid
    } as const;
  }

  await params.prisma.release.update({
    where: { id: params.releaseId },
    data: {
      confirmed: params.paid,
      // Marked paid: the moderators get it now, moderation times count from here. Paid mark taken
      // back: the release waits for payment again, so it is no longer "в работе" and the artist
      // may withdraw it as before.
      roles: (params.paid
        ? withReleaseTimelineStamp(
            withPaidExtras((release.roles ?? {}) as Record<string, unknown>, countReleaseExtras(release.track ?? [])),
            "queuedAt"
          )
        : withoutReleaseModerationClaim(release.roles)) as Prisma.InputJsonValue
    }
  });

  return {
    releaseId: params.releaseId,
    confirmed: params.paid
  } as const;
}

export type ReleaseModerationClaimResult =
  | { ok: true; claim: ReleaseModerationClaim | null }
  | { ok: false; status: 404 | 409; error: string };

/**
 * "Взять в работу" (claim: true) / "Вернуть в очередь" (claim: false). The row is locked like the
 * artist's cancel/edit routes lock it, so a claim and an artist's change never both pass.
 */
export async function setReleaseModerationClaimByAdmin(params: {
  prisma: PrismaClient;
  adminId: string;
  adminName?: string | null;
  releaseId: string;
  claim: boolean;
  now?: Date;
}): Promise<ReleaseModerationClaimResult> {
  return params.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "icecream"."release" WHERE id::text = ${params.releaseId} FOR UPDATE`;
    const release = await tx.release.findUnique({
      where: { id: params.releaseId },
      select: { id: true, status: true, confirmed: true, roles: true }
    });
    if (!release) return { ok: false as const, status: 404 as const, error: "Релиз не найден." };

    const current = getActiveReleaseModerationClaim(release.status, release.roles);
    if (!params.claim) {
      if (!current) return { ok: true as const, claim: null };
      await tx.release.update({
        where: { id: release.id },
        data: { roles: withoutReleaseModerationClaim(release.roles) as Prisma.InputJsonValue }
      });
      await createAdminLog(tx, {
        adminId: params.adminId,
        action: "release.moderation_unclaim",
        targetType: "release",
        targetId: release.id,
        oldValue: current
      });
      return { ok: true as const, claim: null };
    }

    if (getReleaseLifecycleStatus(release.status, release.roles) !== "moderation") {
      return { ok: false as const, status: 409 as const, error: "Взять в работу можно только релиз на модерации." };
    }
    if (isReleaseAwaitingPayment(release)) {
      return { ok: false as const, status: 409 as const, error: "Релиз ждёт оплаты: возьмите его в работу после оплаты." };
    }
    if (current) {
      if (current.adminId === params.adminId) return { ok: true as const, claim: current };
      return {
        ok: false as const,
        status: 409 as const,
        error: `Релиз уже взял в работу ${current.adminName ?? "другой модератор"}.`
      };
    }

    const roles = withReleaseModerationClaim(release.roles, {
      adminId: params.adminId,
      adminName: params.adminName,
      at: params.now
    });
    await tx.release.update({ where: { id: release.id }, data: { roles: roles as Prisma.InputJsonValue } });
    const claim = getActiveReleaseModerationClaim(release.status, roles);
    await createAdminLog(tx, {
      adminId: params.adminId,
      action: "release.moderation_claim",
      targetType: "release",
      targetId: release.id,
      newValue: claim
    });
    return { ok: true as const, claim };
  });
}

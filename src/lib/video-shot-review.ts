import type { Prisma, PrismaClient } from "@prisma/client";

import { createAdminLog } from "@/lib/admin-log-service";
import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { buildReleaseCoverCandidateUrls } from "@/lib/release-cover";
import { isReleaseCopyClosed } from "@/lib/release-deletion-state";
import {
  describeVideoShotRejection,
  isOwnVideoShotUpload,
  readTrackVideoShotFile,
  readVideoShotReviews,
  resolveVideoShotStatus,
  withVideoShotDecision,
  type VideoShotDecision,
  type VideoShotRejectReason,
  type VideoShotReview,
  type VideoShotStatus
} from "@/lib/video-shot-shared";

export * from "@/lib/video-shot-shared";

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * Video shots are not delivered with the release: Zvonko does not take them, so after the release
 * is approved an admin sends each one to Yandex by mail. This tracks that work per track, in
 * `release.roles.videoShots[trackId]`, with no table of its own. A review is tied to the file it
 * was made for: a new file (replaced by the artist or in an approved edit) is "pending" again.
 * The artist hears only about a rejection, never about sending or publishing.
 */

export interface VideoShotQueueItem {
  releaseId: string;
  trackId: string;
  releaseTitle: string;
  trackTitle: string;
  trackNumber: number;
  artist: string;
  userLabel: string;
  upc: string | null;
  isrc: string | null;
  releaseDate: string | null;
  /** Likely cover URLs, tried in turn (the list does not probe storage for every cover). */
  coverUrls: string[];
  file: string;
  downloadUrl: string;
  status: VideoShotStatus;
  review: VideoShotReview | null;
}

function videoShotDownloadUrl(releaseId: string, trackId: string): string {
  return `/api/admin/releases/${releaseId}/files/${encodeURIComponent(`track-${trackId}-video_shot`)}/download`;
}

/** Every video shot of an approved, live release, newest release first. */
export async function listVideoShotQueue(prisma: PrismaClient): Promise<VideoShotQueueItem[]> {
  const releases = await prisma.release.findMany({
    where: { track: { some: { video_shot: { not: null } } } },
    orderBy: { date: "desc" },
    select: {
      id: true,
      title: true,
      performer: true,
      upc: true,
      date: true,
      preview: true,
      status: true,
      roles: true,
      userId: true,
      user: { select: { name: true, email: true } },
      track: {
        orderBy: { index: "asc" },
        select: { id: true, index: true, title: true, isrc: true, video_shot: true, video: true }
      }
    }
  });

  const items: VideoShotQueueItem[] = [];
  for (const release of releases) {
    if (isReleaseCopyClosed(release.roles)) continue;
    // Copies on moderation and unapproved releases are not sent yet: they join after approval.
    if (getReleaseLifecycleStatus(release.status, release.roles) !== "approved") continue;
    const reviews = readVideoShotReviews(release.roles);
    for (const track of release.track) {
      const file = readTrackVideoShotFile(track);
      if (!file) continue;
      const review = reviews[track.id];
      const status = resolveVideoShotStatus(file, review);
      items.push({
        releaseId: release.id,
        trackId: track.id,
        releaseTitle: release.title || "Без названия",
        trackTitle: track.title || `Трек ${track.index}`,
        trackNumber: track.index,
        artist: release.performer?.trim() || "—",
        userLabel: release.user?.name?.trim() || release.user?.email || "—",
        upc: release.upc,
        isrc: track.isrc,
        releaseDate: release.date ? release.date.toISOString() : null,
        coverUrls: buildReleaseCoverCandidateUrls({
          id: release.id,
          preview: release.preview,
          roles: release.roles,
          userId: release.userId,
          title: release.title
        }),
        file,
        downloadUrl: videoShotDownloadUrl(release.id, track.id),
        status,
        review: status === "pending" ? null : review ?? null
      });
    }
  }
  return items;
}

export type VideoShotActionResult = { ok: true } | { ok: false; status: number; error: string };

/**
 * An admin decision on one video shot. `file` is the file the admin saw: if the artist replaced it
 * meanwhile, the decision is refused instead of landing on a file nobody looked at.
 */
export async function decideVideoShot(params: {
  prisma: PrismaClient;
  adminId: string;
  releaseId: string;
  trackId: string;
  file: string;
  decision: VideoShotDecision | "pending";
  reason?: VideoShotRejectReason;
  comment?: string;
}): Promise<VideoShotActionResult> {
  const release = await params.prisma.release.findUnique({
    where: { id: params.releaseId },
    select: {
      id: true,
      title: true,
      userId: true,
      roles: true,
      track: { where: { id: params.trackId }, select: { id: true, title: true, video_shot: true, video: true } }
    }
  });
  const track = release?.track[0];
  if (!release || !track) return { ok: false, status: 404, error: "Трек не найден." };
  const file = readTrackVideoShotFile(track);
  if (!file) return { ok: false, status: 409, error: "У трека больше нет видеошота." };
  if (file !== params.file) {
    return { ok: false, status: 409, error: "Артист уже заменил видеошот. Обновите страницу и посмотрите новый файл." };
  }
  if (params.decision === "rejected" && !params.reason) {
    return { ok: false, status: 400, error: "Выберите причину." };
  }

  const roles = withVideoShotDecision(release.roles, {
    trackId: track.id,
    file,
    decision: params.decision,
    adminId: params.adminId,
    reason: params.reason,
    comment: params.comment
  });
  await params.prisma.release.update({ where: { id: release.id }, data: { roles: roles as Prisma.InputJsonValue } });
  await createAdminLog(params.prisma, {
    adminId: params.adminId,
    action: `video_shot_${params.decision}`,
    targetType: "release",
    targetId: release.id,
    comment: `Видеошот «${track.title}»: ${params.decision}`,
    payload: { trackId: track.id, file, reason: params.reason ?? null }
  });

  if (params.decision === "rejected") {
    const reasonFull = describeVideoShotRejection({ reason: params.reason, comment: params.comment?.trim() });
    // It goes mid-sentence: "не подошёл: в видео есть звук".
    const reasonText = reasonFull.charAt(0).toLowerCase() + reasonFull.slice(1);
    await deliverUserNotificationSafely(params.prisma, {
      // One notice per rejected file: a second rejection of a new file is a new notice.
      id: `release-video-shot-rejected-${track.id}-${Date.now()}`,
      userId: release.userId,
      kind: "release_video_shot_rejected",
      title: "Видеошот не подошёл",
      message: `Видеошот к треку «${track.title}» (релиз «${release.title || "Без названия"}») не подошёл: ${reasonText}. Загрузите новый файл в карточке релиза — платить ещё раз не нужно.`,
      href: `/dashboard/releases?videoShot=${encodeURIComponent(release.id)}`,
      sendEmail: false,
      resetReadState: true
    });
  }
  return { ok: true };
}

/**
 * The artist replaces a rejected video shot without sending the release to moderation again: it is
 * already paid, and the new file goes straight to the admins' "Ждут отправки".
 */
export async function replaceRejectedVideoShot(params: {
  prisma: PrismaClient;
  userId: string;
  releaseId: string;
  trackId: string;
  file: { storageKey: string; url?: string; fileName?: string; contentType?: string; sizeBytes?: number };
}): Promise<VideoShotActionResult> {
  const storageKey = params.file.storageKey?.trim() ?? "";
  if (!isOwnVideoShotUpload(storageKey, params.userId)) {
    return { ok: false, status: 400, error: "Загрузите видео в формате MP4 или MOV." };
  }
  const release = await params.prisma.release.findFirst({
    where: { id: params.releaseId, userId: params.userId },
    select: {
      id: true,
      roles: true,
      track: { orderBy: { index: "asc" }, select: { id: true, index: true, title: true, video_shot: true, video: true } }
    }
  });
  const track = release?.track.find((item) => item.id === params.trackId);
  if (!release || !track) return { ok: false, status: 404, error: "Трек не найден." };
  const current = readTrackVideoShotFile(track);
  const review = readVideoShotReviews(release.roles)[track.id];
  if (!current || resolveVideoShotStatus(current, review) !== "rejected") {
    return { ok: false, status: 409, error: "Этот видеошот сейчас не нужно заменять." };
  }

  // The cabinet and the admin card read the wizard form first, so the file is replaced there too.
  const root = { ...(asRecord(release.roles) ?? {}) };
  const submission = asRecord(root.submissionData);
  const position = release.track.findIndex((item) => item.id === track.id);
  if (submission && Array.isArray(submission.tracks) && asRecord(submission.tracks[position])) {
    const tracks = [...submission.tracks];
    tracks[position] = {
      ...(asRecord(tracks[position]) ?? {}),
      videoShotFile: {
        storageKey,
        url: params.file.url ?? "",
        fileName: params.file.fileName ?? storageKey.split("/").pop(),
        contentType: params.file.contentType ?? "video/mp4",
        sizeBytes: params.file.sizeBytes
      }
    };
    root.submissionData = { ...submission, tracks };
  }

  await params.prisma.$transaction([
    params.prisma.track.update({ where: { id: track.id }, data: { video_shot: storageKey } }),
    params.prisma.release.update({ where: { id: release.id }, data: { roles: root as Prisma.InputJsonValue } })
  ]);
  return { ok: true };
}

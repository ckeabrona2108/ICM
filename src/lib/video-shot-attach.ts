import type { Prisma, PrismaClient } from "@prisma/client";

import { countReleaseExtras, planExtrasSupplement, readPaidExtras, withPaidExtras } from "@/lib/release-extras-supplement";
import type { ReleasePricingTrack } from "@/lib/release-pricing";
import { sendTelegramMessage } from "@/lib/telegram-notifier";
import { readTrackVideoShotFile } from "@/lib/video-shot-shared";

/**
 * A video shot added to a released track on its own, without an edited copy and a second
 * moderation: the file goes on the track and straight to the admins' «Видеошоты».
 */

/** `orders.metadata.purpose` of a payment for one video shot of a released release. */
export const VIDEO_SHOT_ORDER_PURPOSE = "video_shot";
/** Key in `release.roles`: shots added this way, so an older edit approved later does not wipe them. */
export const DIRECT_VIDEO_SHOTS_KEY = "videoShotsAdded";

export interface VideoShotUpload {
  storageKey: string;
  url?: string;
  fileName?: string;
  contentType?: string;
  sizeBytes?: number;
}

export type AttachVideoShotOutcome = "attached" | "same_file" | "occupied" | "no_track";

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function readVideoShotUpload(value: unknown): VideoShotUpload | null {
  const record = asRecord(value);
  const storageKey = asString(record?.storageKey);
  if (!record || !storageKey) return null;
  const upload: VideoShotUpload = { storageKey };
  const url = asString(record.url);
  const fileName = asString(record.fileName);
  const contentType = asString(record.contentType);
  if (url) upload.url = url;
  if (fileName) upload.fileName = fileName.slice(0, 200);
  if (contentType) upload.contentType = contentType;
  if (typeof record.sizeBytes === "number" && Number.isFinite(record.sizeBytes)) upload.sizeBytes = record.sizeBytes;
  return upload;
}

/** The cabinet and the admin card read the wizard form first, so the file is written there too. */
export function withSubmissionVideoShot(
  roles: Record<string, unknown>,
  position: number,
  file: VideoShotUpload
): Record<string, unknown> {
  const submission = asRecord(roles.submissionData);
  if (!submission || !Array.isArray(submission.tracks) || !asRecord(submission.tracks[position])) return roles;
  const tracks = [...submission.tracks];
  tracks[position] = {
    ...(asRecord(tracks[position]) ?? {}),
    videoShotFile: {
      storageKey: file.storageKey,
      url: file.url ?? "",
      fileName: file.fileName ?? file.storageKey.split("/").pop(),
      contentType: file.contentType ?? "video/mp4",
      sizeBytes: file.sizeBytes
    }
  };
  return { ...roles, submissionData: { ...submission, tracks } };
}

/** What adding a video shot to one track costs now, in rubles; 0 when it is included or paid before. */
export function videoShotPriceRub(params: {
  tracks: ReadonlyArray<ReleasePricingTrack & { id: string }>;
  trackId: string;
  roles: unknown;
  extrasIncluded: boolean;
}): number {
  const plan = planExtrasSupplement({
    paidTracks: params.tracks,
    nextTracks: params.tracks.map((track) => (track.id === params.trackId ? { ...track, video_shot: "new" } : track)),
    paidExtras: readPaidExtras(params.roles),
    extrasIncluded: params.extrasIncluded
  });
  return plan?.price.totalRub ?? 0;
}

/**
 * Puts the file on the track. Call inside a transaction: the release row is locked, so a payment
 * applied by the webhook and by the return page at once adds the shot a single time.
 */
export async function attachVideoShot(
  tx: Prisma.TransactionClient,
  params: { userId: string; releaseId: string; trackId: string; file: VideoShotUpload; now?: Date }
): Promise<AttachVideoShotOutcome> {
  await tx.$executeRaw`SELECT id FROM icecream.release WHERE id = ${params.releaseId}::uuid FOR UPDATE`;
  const release = await tx.release.findFirst({
    where: { id: params.releaseId, userId: params.userId },
    select: { id: true, roles: true, track: { orderBy: { index: "asc" } } }
  });
  const position = release?.track.findIndex((track) => track.id === params.trackId) ?? -1;
  if (!release || position < 0) return "no_track";
  const current = readTrackVideoShotFile(release.track[position]);
  if (current) return current === params.file.storageKey ? "same_file" : "occupied";

  const roles = asRecord(release.roles) ?? {};
  const tracksNow = release.track.map((track, index) =>
    index === position ? { ...track, video_shot: params.file.storageKey } : track
  );
  const next = withPaidExtras(
    {
      ...withSubmissionVideoShot(roles, position, params.file),
      [DIRECT_VIDEO_SHOTS_KEY]: {
        ...(asRecord(roles[DIRECT_VIDEO_SHOTS_KEY]) ?? {}),
        [params.trackId]: { file: params.file, addedAt: (params.now ?? new Date()).toISOString() }
      }
    },
    countReleaseExtras(tracksNow)
  );
  await tx.track.update({ where: { id: params.trackId }, data: { video_shot: params.file.storageKey } });
  await tx.release.update({ where: { id: release.id }, data: { roles: next as Prisma.InputJsonValue } });
  return "attached";
}

/**
 * An approved edit replaces the original's tracks. If it was started before a video shot was added
 * directly, it knows nothing about that shot: returns the shot to keep, else null.
 */
export function directVideoShotToKeep(params: {
  sourceRoles: unknown;
  sourceTrack: { id: string; video_shot?: string | null; video?: string | null } | null | undefined;
  copyVideoShot: string | null | undefined;
  copyCreatedAt: Date | null;
}): VideoShotUpload | null {
  if (asString(params.copyVideoShot) || !params.sourceTrack) return null;
  const current = readTrackVideoShotFile(params.sourceTrack);
  if (!current) return null;
  const added = asRecord(asRecord(asRecord(params.sourceRoles)?.[DIRECT_VIDEO_SHOTS_KEY])?.[params.sourceTrack.id]);
  const addedAt = new Date(asString(added?.addedAt) ?? "");
  if (Number.isNaN(addedAt.getTime())) return null;
  // Started after the shot was added: the artist saw it and took it off on purpose.
  if (params.copyCreatedAt && params.copyCreatedAt.getTime() > addedAt.getTime()) return null;
  const file = readVideoShotUpload(added?.file);
  // A shot replaced after a rejection keeps its newer file.
  return file && file.storageKey === current ? file : { storageKey: current };
}

export function buildVideoShotTelegramText(payload: {
  trackTitle: string;
  releaseTitle: string;
  artistName: string;
  replaced?: boolean;
}): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.NEXTAUTH_URL?.trim() || "http://localhost:3000").replace(/\/$/u, "");
  return [
    payload.replaced ? "Артист заменил видеошот" : "Новый видеошот",
    `${payload.trackTitle} — ${payload.artistName}`,
    ...(payload.releaseTitle === payload.trackTitle ? [] : [`Релиз: ${payload.releaseTitle}`]),
    `${base}/admin/video-shots`
  ].join("\n");
}

/** Tells the admins a video shot waits in «Видеошоты». Never fails the artist's request. */
export async function notifyVideoShotWaiting(
  prisma: PrismaClient,
  params: { releaseId: string; trackId: string; replaced?: boolean; send?: (text: string) => Promise<unknown> }
): Promise<void> {
  try {
    const track = await prisma.track.findUnique({
      where: { id: params.trackId },
      select: { title: true, release: { select: { title: true, performer: true } } }
    });
    if (!track) return;
    await (params.send ?? sendTelegramMessage)(
      buildVideoShotTelegramText({
        trackTitle: track.title?.trim() || "Без названия",
        releaseTitle: track.release?.title?.trim() || "Без названия",
        artistName: track.release?.performer?.trim() || "Неизвестный исполнитель",
        replaced: params.replaced
      })
    );
  } catch (error) {
    console.error("[video-shot] admin notification failed", { releaseId: params.releaseId, error });
  }
}

/**
 * Video shot review state shared by the server and the admin / cabinet pages (no server imports).
 * See video-shot-review.ts for the queue and the actions.
 */

export const VIDEO_SHOTS_ROLES_KEY = "videoShots";

export type VideoShotStatus = "pending" | "sent" | "published" | "rejected";
export type VideoShotDecision = Exclude<VideoShotStatus, "pending">;

export const VIDEO_SHOT_REJECT_REASONS = {
  sound: "В видео есть звук",
  format: "Неверный формат или ориентация",
  duration: "Не подходит длительность",
  quality: "Плохое качество",
  content: "Содержание не подходит: текст, логотипы или чужие материалы",
  other: "Другое"
} as const;
export type VideoShotRejectReason = keyof typeof VIDEO_SHOT_REJECT_REASONS;

export interface VideoShotReview {
  /** The file the decision was made for (track.video_shot at that moment). */
  file: string;
  status: VideoShotDecision;
  decidedAt: string;
  adminId: string;
  sentAt?: string;
  publishedAt?: string;
  reason?: VideoShotRejectReason;
  comment?: string;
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

export function isVideoShotRejectReason(value: unknown): value is VideoShotRejectReason {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(VIDEO_SHOT_REJECT_REASONS, value);
}

export function readVideoShotReviews(roles: unknown): Record<string, VideoShotReview> {
  const raw = asRecord(asRecord(roles)?.[VIDEO_SHOTS_ROLES_KEY]);
  if (!raw) return {};
  const reviews: Record<string, VideoShotReview> = {};
  for (const [trackId, value] of Object.entries(raw)) {
    const record = asRecord(value);
    const file = asString(record?.file);
    const status = asString(record?.status);
    if (!record || !file || (status !== "sent" && status !== "published" && status !== "rejected")) continue;
    const review: VideoShotReview = {
      file,
      status,
      decidedAt: asString(record.decidedAt) ?? "",
      adminId: asString(record.adminId) ?? ""
    };
    const sentAt = asString(record.sentAt);
    const publishedAt = asString(record.publishedAt);
    const comment = asString(record.comment);
    if (sentAt) review.sentAt = sentAt;
    if (publishedAt) review.publishedAt = publishedAt;
    if (isVideoShotRejectReason(record.reason)) review.reason = record.reason;
    if (comment) review.comment = comment;
    reviews[trackId] = review;
  }
  return reviews;
}

/** The track's own video shot file, or null (none, or the same file as the video clip). */
export function readTrackVideoShotFile(track: { video_shot?: string | null; video?: string | null }): string | null {
  const shot = asString(track.video_shot);
  if (!shot) return null;
  return shot === asString(track.video) ? null : shot;
}

/** Status of the current file: a review made for another file does not count. */
export function resolveVideoShotStatus(file: string, review: VideoShotReview | undefined): VideoShotStatus {
  return review && review.file === file ? review.status : "pending";
}

export function describeVideoShotRejection(review: Pick<VideoShotReview, "reason" | "comment">): string {
  const reason = review.reason && review.reason !== "other" ? VIDEO_SHOT_REJECT_REASONS[review.reason] : null;
  return [reason, review.comment].filter(Boolean).join(". ") || "Видеошот не подошёл";
}

export function withVideoShotDecision(
  roles: unknown,
  params: {
    trackId: string;
    file: string;
    decision: VideoShotDecision | "pending";
    adminId: string;
    reason?: VideoShotRejectReason;
    comment?: string;
    now?: Date;
  }
): Record<string, unknown> {
  const root = { ...(asRecord(roles) ?? {}) };
  const reviews = { ...(asRecord(root[VIDEO_SHOTS_ROLES_KEY]) ?? {}) };
  const previous = readVideoShotReviews(roles)[params.trackId];
  const samePrevious = previous && previous.file === params.file ? previous : undefined;
  if (params.decision === "pending") {
    delete reviews[params.trackId];
  } else {
    const now = (params.now ?? new Date()).toISOString();
    const next: VideoShotReview = {
      file: params.file,
      status: params.decision,
      decidedAt: now,
      adminId: params.adminId
    };
    // "Опубликован" keeps when it was sent; a step back to "Отправлено" keeps the first sending date.
    const sentAt = params.decision === "sent" ? samePrevious?.sentAt ?? now : samePrevious?.sentAt;
    if (sentAt && params.decision !== "rejected") next.sentAt = sentAt;
    if (params.decision === "published") next.publishedAt = now;
    if (params.decision === "rejected") {
      next.reason = params.reason ?? "other";
      const comment = params.comment?.trim();
      if (comment) next.comment = comment.slice(0, 500);
    }
    reviews[params.trackId] = next;
  }
  root[VIDEO_SHOTS_ROLES_KEY] = reviews;
  return root;
}

/** Rejected video shots of a release the artist still has to replace (cabinet notice). */
export function listOpenVideoShotRejections(
  roles: unknown,
  tracks: ReadonlyArray<{ id: string; index: number; title: string; video_shot?: string | null; video?: string | null }>
): Array<{ trackId: string; trackNumber: number; trackTitle: string; message: string }> {
  const reviews = readVideoShotReviews(roles);
  return tracks
    .slice()
    .sort((a, b) => a.index - b.index)
    .flatMap((track) => {
      const file = readTrackVideoShotFile(track);
      const review = reviews[track.id];
      if (!file || !review || resolveVideoShotStatus(file, review) !== "rejected") return [];
      return [{ trackId: track.id, trackNumber: track.index, trackTitle: track.title, message: describeVideoShotRejection(review) }];
    });
}


const VIDEO_SHOT_EXTENSIONS = new Set(["mp4", "mov"]);

/** A file the artist uploaded themselves (presigned upload keys are `uploads/<userId>/…`). */
export function isOwnVideoShotUpload(storageKey: string, userId: string): boolean {
  if (!storageKey.startsWith(`uploads/${userId}/`) || storageKey.includes("..")) return false;
  const extension = storageKey.split(".").pop()?.toLowerCase() ?? "";
  return VIDEO_SHOT_EXTENSIONS.has(extension);
}

/** The letter to Yandex, in the owner's own wording. The link opens the video without signing in. */
export function buildVideoShotLetter(item: {
  trackTitle: string;
  artist: string;
  upc: string | null;
  isrc: string | null;
  publicUrl: string | null;
}): string {
  return [
    `Просьба добавить видеошот${item.publicUrl ? ` - ${item.publicUrl}` : ""}`,
    `Трек ${item.trackTitle} — ${item.artist}`,
    `UPC ${item.upc || "—"}`,
    `ISRC ${item.isrc || "—"}`
  ].join("\n");
}

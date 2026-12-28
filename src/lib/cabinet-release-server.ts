import { resolveReleaseCreatedAt } from "@/lib/release-created-at";
import { describePendingExtrasSupplement } from "@/lib/release-extras-supplement";
import type { verification_status } from "@prisma/client";

import type {
  CabinetRelease,
  CabinetReleaseStatus,
  CabinetTrack,
  CabinetTrackPerson,
  ModerationRemark
} from "@/lib/cabinet-types";
import { getReleasePriorityFromRoles } from "@/lib/release-priority";
import { listOpenVideoShotRejections, readTrackVideoShotFile } from "@/lib/video-shot-shared";
import { getReleasePaymentDisplayFromRoles } from "@/lib/release-quota";
import {
  getReleaseLifecycleStatus,
  shouldTreatReleaseAsApproved
} from "@/lib/release-counts";
import { getReleaseCoverAsset, normalizeReleaseCoverUrl } from "@/lib/release-cover";
import { resolveTrackAudioAsset } from "@/lib/release-media-asset";
import { getSceneShowcaseState } from "@/lib/scene-showcase-state";
import { getReleaseDeletionState } from "@/lib/release-deletion-state";
import { readReleaseTimeline } from "@/lib/release-timeline";
import { isReleaseClaimedByModerator, readReleaseModerationWithdrawnAt } from "@/lib/release-moderation-claim";
import { getReleaseResubmission, readReleaseCopySourceId } from "@/lib/release-resubmission";
import { readReleaseDelivery } from "@/lib/release-delivery";

export interface CabinetReleaseSource {
  id: string;
  userId: string;
  title: string;
  upc: string | null;
  date: Date;
  startDate: Date;
  preorderDate: Date;
  type?: "single" | "ep" | "album";
  genre: string;
  status: verification_status;
  confirmed: boolean;
  labelName: string | null;
  preview: string;
  performer: string | null;
  roles: unknown;
  rejectReason?: string | null;
  moderatorComment?: string | null;
  moderationRemarks?: unknown;
  moderationReturnedAt?: Date | null;
  moderationStartedAt?: Date | null;
  priority?: boolean | null;
  earlyStartInRussia?: boolean | null;
  track: Array<{
    id: string;
    index: number;
    title: string;
    subtitle: string | null;
    track: string;
    isrc: string | null;
    partner_code: string | null;
    language: string | null;
    preview_start: string | null;
    focus: boolean | null;
    explicit: boolean | null;
    author_rights: string | null;
    durationSec?: number | null;
    video_shot?: string | null;
    roles: unknown;
  }>;
}

interface SubmissionTrackLike {
  id?: string;
  fileName?: string;
  title?: string;
  subtitle?: string;
  durationSec?: number | null;
  isrc?: string;
  partnerCode?: string;
  trackPersons?: CabinetTrackPerson[];
  copyrightPct?: string;
  relatedRightsPct?: string;
  previewStart?: string;
  focusTrack?: boolean;
  versionExplicit?: boolean;
  metadataLanguage?: string;
  audioFile?: unknown;
  audioUpload?: unknown;
  audioUrl?: unknown;
  audio?: unknown;
  track?: unknown;
}

function inflateTrackData(value: { roles: unknown } & Record<string, unknown>): Record<string, unknown> {
  const roles = asRecord(value.roles);
  return roles ? { ...roles, ...value } : value;
}

export function toCabinetStatus(
  status: verification_status,
  confirmed: boolean,
  roles: unknown,
  upc: string | null
): CabinetReleaseStatus {
  const lifecycle = getReleaseLifecycleStatus(status, roles);
  if (lifecycle === "dsp_confirmed") return "dsp_confirmed";
  if (
    shouldTreatReleaseAsApproved({
      status,
      confirmed,
      upc,
      roles
    })
  ) {
    return "approved";
  }

  if (lifecycle === "approved") return "approved";
  if (lifecycle === "changes_required") return "changes_required";
  if (lifecycle === "pending_verification") return "pending_verification";
  if (lifecycle === "moderation") return "moderation";
  if (lifecycle === "draft") return "draft";
  if (lifecycle === "archived") return "archived";

  return confirmed ? "moderation" : "draft";
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatDateTime(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function normalizeDuration(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "00:00";
  if (/^\d{1,2}:\d{2}$/u.test(raw)) {
    const [m, s] = raw.split(":");
    return `${m.padStart(2, "0")}:${s}`;
  }
  return "00:00";
}

function formatDurationFromSeconds(value: number | null | undefined): string | null {
  if (!Number.isFinite(value) || (value ?? 0) <= 0) return null;
  const safe = Math.max(0, Math.floor(value ?? 0));
  const mm = String(Math.floor(safe / 60)).padStart(2, "0");
  const ss = String(safe % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function parseSubmissionTracks(roles: unknown): SubmissionTrackLike[] {
  const root = asRecord(roles);
  const submission = root ? asRecord(root.submissionData) : null;
  const tracksRaw = submission?.tracks;
  if (!Array.isArray(tracksRaw)) return [];
  return tracksRaw
    .filter((item) => item && typeof item === "object" && !Array.isArray(item))
    .map((item) => item as SubmissionTrackLike);
}

export function resolveReleaseUpc(source: { upc: string | null; roles: unknown }): string | null {
  const explicitUpc = source.upc?.trim() || null;
  if (explicitUpc) return explicitUpc;
  const root = asRecord(source.roles);
  const submission = root ? asRecord(root.submissionData) : null;
  const fallbackUpc =
    asString(submission?.upc) ??
    asString(root?.upc) ??
    asString(root?.releaseUpc) ??
    asString(root?.release_upc);
  return fallbackUpc ?? null;
}

function normalizeTrackPersons(value: unknown): CabinetTrackPerson[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => asRecord(item))
    .filter(Boolean)
    .map((item) => ({
      name: asString(item?.name) ?? asString(item?.person) ?? "",
      role: asString(item?.role) ?? ""
    }))
    .filter((item) => item.name && item.role);
}

function resolveReleaseArtist(source: { performer: string | null; roles: unknown }): string | null {
  const explicit = source.performer?.trim();
  if (explicit) return explicit;

  const root = asRecord(source.roles);
  const submission = root ? asRecord(root.submissionData) : null;
  const personsRaw = submission?.persons;
  if (!Array.isArray(personsRaw)) return null;

  const performerNames = personsRaw
    .map((item) => asRecord(item))
    .filter(Boolean)
    .filter((item) => {
      const role = asString(item?.role)?.toLowerCase();
      return role === "исполнитель";
    })
    .map((item) => asString(item?.name) ?? "")
    .filter(Boolean);

  return performerNames.join(", ") || null;
}

async function mapTracks(
  tracks: CabinetReleaseSource["track"],
  submissionTracks: SubmissionTrackLike[]
): Promise<CabinetTrack[]> {
  if (tracks.length === 0 && submissionTracks.length > 0) {
    return submissionTracks.map((track, index) => ({
      num: index + 1,
      title: track.title?.trim() || track.fileName?.trim() || `Трек ${index + 1}`,
      duration: formatDurationFromSeconds(track.durationSec) ?? "00:00",
      audioUrl: null,
      subtitle: track.subtitle?.trim() || "",
      isrc: track.isrc?.trim() || null,
      partnerCode: null,
      trackPersons: normalizeTrackPersons(track.trackPersons),
      copyrightPct: track.copyrightPct?.trim() || null,
      relatedRightsPct: track.relatedRightsPct?.trim() || null,
      previewStart: track.previewStart?.trim() || null,
      focusTrack: Boolean(track.focusTrack),
      versionExplicit: Boolean(track.versionExplicit),
      metadataLanguage: track.metadataLanguage?.trim() || null,
      durationSec: track.durationSec ?? null
    }));
  }

  return Promise.all(
    tracks
      .slice()
      .sort((a, b) => a.index - b.index)
      .map(async (track, index) => {
      const trackData = inflateTrackData(track as typeof track & Record<string, unknown>);
      const submissionTrack = submissionTracks.find((item) => item.id === track.id) ?? submissionTracks[index];
      const resolvedAudio = await resolveTrackAudioAsset({
        trackId: track.id,
        trackTitle: track.title,
        audioFile: submissionTrack?.audioFile ?? trackData.audioFile,
        audioUpload: submissionTrack?.audioUpload ?? trackData.audioUpload,
        audioUrl: submissionTrack?.audioUrl ?? trackData.audioUrl,
        audio: submissionTrack?.audio ?? trackData.audio,
        track: submissionTrack?.track ?? track.track
      });
      const resolvedDurationSec = [submissionTrack?.durationSec, trackData.durationSec].find((value): value is number => typeof value === "number") ?? null;

      return {
        num: track.index > 0 ? track.index : index + 1,
        title: track.title,
        duration: normalizeDuration(track.track),
        audioUrl: resolvedAudio.url,
        storedAudioUrl: asString(asRecord(trackData.audioFile)?.storageKey) ? resolvedAudio.url : null,
        subtitle: track.subtitle?.trim() || "",
        isrc: track.isrc ?? null,
        // Our code in Zvonko (GUT): internal, the artist does not see it.
        partnerCode: null,
        trackPersons: normalizeTrackPersons(Array.isArray(track.roles) ? track.roles : asRecord(track.roles)?.trackPersons),
        copyrightPct: track.author_rights ?? null,
        relatedRightsPct: null,
        previewStart: track.preview_start ?? null,
        focusTrack: Boolean(track.focus),
        versionExplicit: Boolean(track.explicit),
        metadataLanguage: track.language ?? null,
        durationSec: resolvedDurationSec
      };
    })
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function normalizeModerationRemarks(value: unknown): ModerationRemark[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => asRecord(item))
    .filter(Boolean)
    .map<ModerationRemark | null>((item) => {
      const field = asString(item?.field);
      const message = asString(item?.message);
      const section = asString(item?.section) ?? undefined;
      if (!field || !message) return null;
      return { field, message, section };
    })
    .filter((item): item is ModerationRemark => item !== null);
}

function extractModerationRemarks(roles: unknown): ModerationRemark[] {
  const root = asRecord(roles);
  const submission = root ? asRecord(root.submissionData) : null;
  const rootRemarks = normalizeModerationRemarks(root?.moderationRemarks);
  if (rootRemarks.length > 0) return rootRemarks;
  return normalizeModerationRemarks(submission?.moderationRemarks);
}

function resolveRejectionReason(release: CabinetReleaseSource): string | undefined {
  const root = asRecord(release.roles);
  const submission = root ? asRecord(root.submissionData) : null;
  return (
    asString(release.rejectReason) ??
    asString(release.moderatorComment) ??
    asString(root?.rejectReason) ??
    asString(root?.rejectionReason) ??
    asString(root?.moderatorComment) ??
    asString(root?.moderationComment) ??
    asString(submission?.rejectReason) ??
    asString(submission?.rejectionReason) ??
    // Not `submission.moderatorComment`: that is the artist's own comment for the moderator.
    asString(submission?.moderationComment) ??
    undefined
  );
}

function resolveModerationReturnedAt(release: CabinetReleaseSource): string | undefined {
  if (release.moderationReturnedAt) {
    return formatDateTime(release.moderationReturnedAt);
  }

  const root = asRecord(release.roles);
  const submission = root ? asRecord(root.submissionData) : null;
  return (
    asString(root?.moderationReturnedAt) ??
    asString(submission?.moderationReturnedAt) ??
    undefined
  );
}

export interface CabinetReleaseSummary {
  id: string;
  title: string;
  artist: string;
  upc: string | null;
  status: CabinetReleaseStatus;
  /** Saved preview URL as is: not checked in S3, so it may 404 (callers show a placeholder). */
  coverUrl: string | null;
}

/**
 * Same title / artist / UPC / status rules as mapReleaseToCabinetRelease, without the S3 lookups
 * for covers and tracks — for quick pickers (support) where the full card is not needed.
 */
export function summarizeCabinetRelease(release: {
  id: string;
  title: string;
  upc: string | null;
  status: verification_status;
  confirmed: boolean;
  preview: string | null;
  performer: string | null;
  roles: unknown;
}): CabinetReleaseSummary {
  const upc = resolveReleaseUpc({ upc: release.upc, roles: release.roles });
  return {
    id: release.id,
    title: release.title?.trim() || "Без названия",
    artist: resolveReleaseArtist({ performer: release.performer, roles: release.roles }) ?? "",
    upc: upc || null,
    status: toCabinetStatus(release.status, release.confirmed, release.roles, upc),
    coverUrl: normalizeReleaseCoverUrl(release.preview, release.id)
  };
}

export async function mapReleaseToCabinetRelease(release: CabinetReleaseSource, number: number): Promise<CabinetRelease> {
  const submissionTracks = parseSubmissionTracks(release.roles);
  const mappedTracks = await mapTracks(release.track, submissionTracks);
  const firstDbTrack = release.track.slice().sort((a, b) => a.index - b.index)[0];
  const firstSubmissionTrack = submissionTracks[0];
  const paymentDisplay = release.confirmed
    ? getReleasePaymentDisplayFromRoles(release.roles)
    : null;
  const submissionData =
    release.roles &&
    typeof release.roles === "object" &&
    !Array.isArray(release.roles) &&
    "submissionData" in (release.roles as Record<string, unknown>)
      ? (release.roles as Record<string, unknown>).submissionData
      : undefined;
  const resolvedUpc = resolveReleaseUpc({
    upc: release.upc,
    roles: release.roles
  });
  const cover = await getReleaseCoverAsset({
    id: release.id,
    preview: release.preview,
    roles: release.roles,
    userId: release.userId,
    title: release.title
  });
  const cabinetStatus = toCabinetStatus(
    release.status,
    release.confirmed,
    release.roles,
    resolvedUpc
  );
  const releaseRemarks = normalizeModerationRemarks(release.moderationRemarks);
  const moderationRemarks = releaseRemarks.length > 0 ? releaseRemarks : extractModerationRemarks(release.roles);
  const rejectionReason = resolveRejectionReason(release);
  const deletionState = getReleaseDeletionState(release.roles);
  const delivery = readReleaseDelivery(submissionData);
  const timeline = readReleaseTimeline(release.roles, { moderationStartedAt: release.moderationStartedAt });
  const created = resolveReleaseCreatedAt({
    recorded: timeline.createdAt,
    sentAt: [timeline.submittedAt, release.moderationStartedAt],
    files: [release.preview, release.roles, release.track],
    releaseDates: [release.date, release.startDate]
  });
  return {
    id: release.id,
    number,
    coverUrl: cover.url ?? "",
    coverUrlCandidates: cover.candidateUrls,
    title: release.title || "Без названия",
    type: release.type,
    artist: resolveReleaseArtist({ performer: release.performer, roles: release.roles }) || "Не указан",
    upc: resolvedUpc || "",
    isrc: firstDbTrack?.isrc || firstSubmissionTrack?.isrc?.trim() || "",
    label: release.labelName?.trim() || "ICECREAMMUSIC",
    createdAt: created ? formatDate(created.date) : undefined,
    createdAtPrecision: created?.precision,
    preorderDate: formatDate(release.preorderDate),
    releaseDate: formatDate(release.date),
    startDate: formatDate(release.startDate),
    territories: delivery.territories.short,
    platforms: delivery.platforms.all
      ? "Все площадки"
      : delivery.platforms.count === 0
        ? delivery.platforms.label
        : `${delivery.platforms.label} площадок`,
    genre: release.genre || "Не указан",
    status: cabinetStatus,
    paid: Boolean(release.confirmed),
    paymentKind: release.confirmed ? paymentDisplay?.kind ?? "paid" : "unpaid",
    paymentLabel: release.confirmed
      ? paymentDisplay?.label ?? "Оплачен"
      : describePendingExtrasSupplement(release.roles, false) ?? "Не оплачен",
    paymentPlan: paymentDisplay?.usage?.plan ?? null,
    tracks: mappedTracks,
    moderationStarted:
      cabinetStatus === "moderation" &&
      (Boolean(release.moderationStartedAt) || Boolean(release.confirmed)),
    moderationClaimed: cabinetStatus === "moderation" && isReleaseClaimedByModerator(release.status, release.roles),
    moderationWithdrawn: cabinetStatus === "changes_required" && readReleaseModerationWithdrawnAt(release.roles) !== null,
    remoderation:
      deletionState?.status !== "deleted" &&
      (cabinetStatus === "moderation" || cabinetStatus === "pending_verification") &&
      Boolean(readReleaseCopySourceId(release.roles) || getReleaseResubmission(release.roles)),
    moderationRemarks: moderationRemarks.length > 0 ? moderationRemarks : undefined,
    moderationReturnedAt: resolveModerationReturnedAt(release),
    moderationSentAt:
      timeline.queuedAt?.toISOString() ?? undefined,
    rejectionReason,
    priority: getReleasePriorityFromRoles(release.roles, Boolean(release.priority)),
    deletionStatus: deletionState?.status,
    deletionRequestedAt: deletionState?.requestedAt,
    earlyRussiaStart: Boolean(release.earlyStartInRussia),
    submissionData,
    videoShotRejections: (() => {
      const rejections = listOpenVideoShotRejections(release.roles, release.track);
      return rejections.length > 0 ? rejections : undefined;
    })(),
    videoShotTracks: release.track
      .slice()
      .sort((a, b) => a.index - b.index)
      .map((track, position) => ({
        trackId: track.id,
        num: mappedTracks[position]?.num ?? position + 1,
        title: track.title?.trim() || `Трек ${position + 1}`,
        hasShot: readTrackVideoShotFile(track) !== null
      })),
    sceneShowcase: getSceneShowcaseState(release.roles)
  };
}

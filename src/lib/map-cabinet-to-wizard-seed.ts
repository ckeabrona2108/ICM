import { ITUNES_NOT_SOLD } from "@/lib/release-itunes";
import type { CabinetRelease } from "@/lib/cabinet-types";
import type { WizardData } from "@/components/release-wizard/wizard-context";
import {
  releaseSubmissionDataSchema,
  type ReleaseSubmissionData
} from "@/lib/release-policy";
import { readReleaseChangeRequest } from "@/lib/release-copy-changes";

function resolveUploadedAudioUrl(input: {
  url?: string | null;
  storageKey?: string | null;
}): string | undefined {
  const directUrl = input.url?.trim();
  if (directUrl) return directUrl;

  const storageKey = input.storageKey?.trim();
  if (!storageKey) return undefined;

  const encoded = storageKey
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  return encoded ? `/api/uploads/object/${encoded}` : undefined;
}

type SeedFileRef = NonNullable<WizardData["tracks"][number]["meta"]["videoFile"]>;

function fileRefKey(file: SeedFileRef | null | undefined): string | null {
  if (!file) return null;
  return file.storageKey || file.url || null;
}

/** A video shot only when it is not the clip itself (older releases sent one file as both). */
function separateVideoShot(
  shot: SeedFileRef | null | undefined,
  clip: SeedFileRef | null | undefined
): SeedFileRef | null {
  if (!shot || !fileRefKey(shot)) return null;
  return fileRefKey(shot) === fileRefKey(clip) ? null : shot;
}

function formatDuration(seconds?: number | null): string | undefined {
  if (!Number.isFinite(seconds) || !seconds || seconds <= 0) return undefined;
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60)
    .toString()
    .padStart(2, "0");
  const s = Math.floor(safe % 60)
    .toString()
    .padStart(2, "0");
  return `${m}:${s}`;
}

/**
 * The artist's comment for the moderator. Returns before this fix wrote the moderator's reason into
 * the same field, so a comment equal to the reason is the moderator's, not the artist's.
 */
function readArtistModeratorComment(comment: string | null | undefined, rejectionReason: string | undefined): string {
  const value = comment?.trim() ?? "";
  if (!value) return "";
  return rejectionReason && value === rejectionReason.trim() ? "" : value;
}

/** Данные релиза из кабинета → черновик в мастере «Новый релиз» */
export function mapCabinetReleaseToWizardSeed(r: CabinetRelease): Partial<WizardData> {
  // Accepted releases are edited as new moderation copies with a fresh product identity.
  const createsCopy = r.status === "approved" || r.status === "distributed";
  const dash = (s: string) => (s === "—" ? "" : s);
  const releaseYear = String(new Date().getUTCFullYear());
  const parsedSubmission = releaseSubmissionDataSchema.safeParse(r.submissionData);
  const submission: ReleaseSubmissionData | null = parsedSubmission.success
    ? parsedSubmission.data
    : null;

  if (submission) {
    const neverSent = r.status === "draft" && !submission.changeRequest;
    return {
      cover: submission.cover,
      coverUpload: submission.coverUpload ?? null,
      coverMeta: submission.coverMeta ?? null,
      title: submission.title,
      subtitle: submission.subtitle ?? "",
      genre: submission.genre,
      subgenre: submission.subgenre ?? "",
      type: submission.type,
      releaseKind: submission.releaseKind ?? "standard",
      label: submission.label,
      customLabel: submission.label !== "ICECREAMMUSIC",
      persons: submission.persons.map((person) => ({
        id: crypto.randomUUID(),
        name: person.name,
        role: person.role,
        ...(person.platformProfiles?.length ? { platformProfiles: person.platformProfiles } : {}),
        ...(person.isNewArtist ? { isNewArtist: true } : {})
      })),
      upc: createsCopy ? "" : submission.upc?.trim() || "",
      transfer: createsCopy ? null : submission.transfer ?? null,
      partnerCode: submission.partnerCode?.trim() || "",
      rightsYear: submission.rightsYear?.trim() || releaseYear,
      preorderDate: submission.preorderDate,
      releaseDate: submission.releaseDate,
      startDate: submission.startDate,
      territoryMode: submission.territoryMode,
      territoryCountries: submission.territoryCountries,
      platformMode: submission.platformMode ?? "all",
      platforms: submission.platforms ?? [],
      coverAi: Boolean(submission.coverAi),
      // Never sent yet: the usual start, not sold. A release already sent keeps what it was sent with.
      itunes: submission.itunes ?? (neverSent ? ITUNES_NOT_SOLD : null),
      language: submission.language,
      tracks: submission.tracks.map((track, index) => ({
        id: crypto.randomUUID(),
        name: track.fileName || `track-${String(index + 1).padStart(2, "0")}`,
        size: track.audioFile?.sizeBytes ?? 0,
        hasAudio: track.hasAudio ?? true,
        audioUrl:
          resolveUploadedAudioUrl({
            url: track.audioFile?.url ?? null,
            storageKey: track.audioFile?.storageKey ?? null
          }) ??
          r.tracks[index]?.audioUrl ??
          undefined,
        audioUpload: track.audioFile ?? null,
        durationSec: track.durationSec ?? undefined,
        durationLabel: formatDuration(track.durationSec ?? undefined),
        meta: {
          title: track.title,
          subtitle: track.subtitle ?? "",
          isrc: track.isrc ?? "",
          partnerCode: track.partnerCode ?? "",
          trackPersons: track.trackPersons.map((person) => ({
            id: crypto.randomUUID(),
            name: person.name,
            role: person.role
          })),
          copyrightPct: track.copyrightPct ?? "",
          relatedRightsPct: track.relatedRightsPct ?? "100",
          previewStart: track.previewStart ?? "",
          instantGratification: Boolean(track.instantGratification),
          focusTrack: Boolean(track.focusTrack),
          versionExplicit: Boolean(track.versionExplicit),
          versionLive: Boolean(track.versionLive),
          versionCover: Boolean(track.versionCover),
          versionRemix: Boolean(track.versionRemix),
          versionInstrumental: Boolean(track.versionInstrumental),
          versionDrugReference: Boolean(track.versionDrugReference),
          aiAssistanceUsed: Boolean(track.aiAssistanceUsed),
          aiGeneratedFullTrack: Boolean(track.aiGeneratedFullTrack),
          aiGeneratedMusicOnly: Boolean(track.aiGeneratedMusicOnly),
          aiGeneratedLyricsOnly: Boolean(track.aiGeneratedLyricsOnly),
          aiProcessedTrackOnly: Boolean(track.aiProcessedTrackOnly),
          metadataLanguage: track.metadataLanguage,
          lyrics: track.lyrics ?? "",
          ringtoneDurationSec: track.ringtoneDurationSec ?? "",
          syncedLyricsFile: track.syncedLyricsFile ?? track.textFile ?? null,
          ringtoneFile: track.ringtoneFile ?? track.karaokeFile ?? null,
          videoFile: track.videoFile ?? track.videoClipFile ?? null,
          // Older releases carry the clip in both fields; only a different file is a video shot.
          videoShotFile: separateVideoShot(track.videoShotFile, track.videoFile ?? track.videoClipFile),
          syncedLyrics: []
        }
      })),
      earlyRussiaStart: Boolean(submission.earlyRussiaStart ?? r.earlyRussiaStart),
      realTimeDelivery: Boolean(submission.realTimeDelivery),
      yandexPreReleaseDate: submission.yandexPreReleaseDate ?? "",
      // VK's own start date and hour are no longer asked for; a release already sent keeps what it was sent with.
      vkStartDate: neverSent ? "" : submission.vkStartDate ?? "",
      vkStartTime: neverSent ? "00:00" : submission.vkStartTime || "00:00",
      vkPreSave: Boolean(submission.vkPreSave),
      vkPreSaveDate: submission.vkPreSaveDate ?? "",
      moderatorComment: readArtistModeratorComment(submission.moderatorComment, r.rejectionReason),
      priorityRelease: Boolean(submission.priorityRelease),
      // A new copy starts with an empty request; a saved copy draft keeps what the artist marked.
      changeRequest: createsCopy ? { areas: [], comment: "" } : readReleaseChangeRequest(submission)
    };
  }

  return {
    cover: r.coverUrl || r.cover || null,
    coverUpload: null,
    coverMeta: {
      mimeType: "image/jpeg",
      sizeBytes: 1024 * 1024,
      width: 3000,
      height: 3000,
      dpi: 72
    },
    title: r.title ?? "",
    subtitle: "",
    genre: r.genre,
    subgenre: "",
    type: null,
    releaseKind: "standard",
    label: r.label,
    customLabel: r.label !== "ICECREAMMUSIC",
    persons: r.artist
      ? [{ id: "seed-artist", name: r.artist, role: "Исполнитель" }]
      : [],
    upc: createsCopy ? "" : r.upc?.trim() || "",
    partnerCode: "",
    rightsYear: releaseYear,
    preorderDate: dash(r.preorderDate),
    releaseDate: dash(r.releaseDate),
    startDate: dash(r.startDate),
    territoryMode: "all",
    territoryCountries: [],
    platformMode: "all",
    platforms: [],
    coverAi: false,
    itunes: null,
    language: "Русский",
    tracks: r.tracks.map((track, index) => ({
      id: crypto.randomUUID(),
      name: track.title?.trim() || `track-${String(index + 1).padStart(2, "0")}`,
      size: 0,
      hasAudio: Boolean(track.audioUrl),
      audioUrl: track.audioUrl ?? undefined,
      audioUpload: null,
      durationSec: track.durationSec ?? undefined,
      durationLabel: formatDuration(track.durationSec ?? undefined),
      meta: {
        title: track.title ?? "",
        subtitle: track.subtitle ?? "",
        isrc: track.isrc ?? "",
        partnerCode: track.partnerCode ?? "",
        trackPersons: (track.trackPersons ?? []).map((person) => ({
          id: crypto.randomUUID(),
          name: person.name,
          role: person.role
        })),
        copyrightPct: track.copyrightPct ?? "",
        relatedRightsPct: track.relatedRightsPct ?? "100",
        previewStart: track.previewStart ?? "",
        instantGratification: false,
        focusTrack: Boolean(track.focusTrack),
        versionExplicit: Boolean(track.versionExplicit),
        versionLive: false,
        versionCover: false,
        versionRemix: false,
        versionInstrumental: false,
        versionDrugReference: false,
        aiAssistanceUsed: false,
        aiGeneratedFullTrack: false,
        aiGeneratedMusicOnly: false,
        aiGeneratedLyricsOnly: false,
        aiProcessedTrackOnly: false,
        metadataLanguage: track.metadataLanguage ?? "Русский",
        lyrics: "",
        ringtoneDurationSec: "",
        syncedLyricsFile: null,
        ringtoneFile: null,
        videoFile: null,
        videoShotFile: null,
        syncedLyrics: []
      }
    })),
    earlyRussiaStart: Boolean(r.earlyRussiaStart),
    realTimeDelivery: false,
    yandexPreReleaseDate: "",
    vkStartDate: "",
    vkStartTime: "00:00",
    vkPreSave: false,
    vkPreSaveDate: "",
    moderatorComment: "",
    priorityRelease: Boolean(r.priority),
    changeRequest: createsCopy ? { areas: [], comment: "" } : null
  };
}

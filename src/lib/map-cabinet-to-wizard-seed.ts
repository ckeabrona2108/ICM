import { ITUNES_NOT_SOLD } from "@/lib/release-itunes";
import type { CabinetRelease } from "@/lib/cabinet-types";
import type { WizardData } from "@/components/release-wizard/wizard-context";
import { readSavedSubmission } from "@/lib/saved-submission";
import { readUpc, storedIsrcs } from "@/lib/release-codes";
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

/** An older release without saved form data still knows its file: the form refers to it instead of sending it again. */
function storedAudioRef(url: string | null | undefined): SeedFileRef | null {
  const path = url?.trim().match(/^(?:https?:\/\/[^/]+)?(\/api\/uploads\/object\/([^?#]+))/u);
  if (!path) return null;
  try {
    return { url: path[1], storageKey: path[2].split("/").map(decodeURIComponent).join("/") };
  } catch {
    return null;
  }
}

/**
 * Drafts made while an approved release opened without its data (until 2026-12-27) were saved that way:
 * no release type, no authors, no audio. They get the original's data back; what the artist did in the
 * draft (the reason, dates, new files) stays.
 */
export function restoreStrippedCopySeed(copy: Partial<WizardData>, original: Partial<WizardData>): Partial<WizardData> {
  // The form never leaves a sent release without a type, so a missing one marks such a draft.
  if (copy.type || !original.type) return copy;
  const authored = (track: WizardData["tracks"][number] | undefined) => {
    const roles = (track?.meta.trackPersons ?? []).filter((person) => person.name.trim()).map((person) => person.role.toLowerCase());
    return roles.some((role) => /музык/u.test(role)) && roles.some((role) => /слов|текст/u.test(role));
  };
  return {
    ...original,
    title: copy.title || original.title,
    genre: copy.genre || original.genre,
    label: copy.label || original.label,
    customLabel: copy.customLabel,
    preorderDate: copy.preorderDate || original.preorderDate,
    startDate: copy.startDate || original.startDate,
    releaseDate: copy.releaseDate || original.releaseDate,
    upc: copy.upc,
    transfer: copy.transfer,
    moderatorComment: copy.moderatorComment || original.moderatorComment,
    changeRequest: copy.changeRequest,
    tracks: (original.tracks ?? []).map((track, index) => {
      const own = copy.tracks?.[index];
      if (!own) return track;
      return {
        ...track,
        ...(own.audioUpload?.storageKey ? { audioUpload: own.audioUpload, audioUrl: own.audioUrl, name: own.name, size: own.size, durationSec: own.durationSec ?? track.durationSec, durationLabel: own.durationLabel ?? track.durationLabel } : {}),
        meta: {
          ...track.meta,
          title: own.meta.title || track.meta.title,
          trackPersons: authored(own) ? own.meta.trackPersons : track.meta.trackPersons,
          lyrics: own.meta.lyrics || track.meta.lyrics,
          syncedLyricsFile: own.meta.syncedLyricsFile ?? track.meta.syncedLyricsFile,
          ringtoneFile: own.meta.ringtoneFile ?? track.meta.ringtoneFile,
          videoFile: own.meta.videoFile ?? track.meta.videoFile,
          videoShotFile: own.meta.videoShotFile ?? track.meta.videoShotFile
        }
      };
    })
  };
}

/** Данные релиза из кабинета → черновик в мастере «Новый релиз» */
export function mapCabinetReleaseToWizardSeed(r: CabinetRelease): Partial<WizardData> {
  // Accepted releases are edited as moderation copies that are merged back into them.
  const createsCopy = r.status === "approved" || r.status === "distributed";
  const dash = (s: string) => (s === "—" ? "" : s);
  const releaseYear = String(new Date().getUTCFullYear());
  const submission = readSavedSubmission(r.submissionData);

  if (submission) {
    const neverSent = r.status === "draft" && !submission.changeRequest;
    // The codes given at acceptance stand in the release rows, not in the form the artist once sent.
    const acceptedIsrcs = createsCopy ? storedIsrcs(submission.tracks, r.tracks) : [];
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
      // An edit keeps the codes of the release: it goes back into the same one.
      upc: createsCopy ? readUpc(r.upc) || readUpc(submission.upc) : submission.upc?.trim() || "",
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
          isrc: acceptedIsrcs[index] || (track.isrc ?? ""),
          partnerCode: track.partnerCode ?? "",
          trackPersons: track.trackPersons.map((person) => ({
            id: crypto.randomUUID(),
            name: person.name,
            role: person.role,
            ...(person.platformProfiles?.length ? { platformProfiles: person.platformProfiles } : {}),
            ...(person.isNewArtist ? { isNewArtist: true } : {})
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
    type: r.type ?? null,
    releaseKind: "standard",
    label: r.label,
    customLabel: r.label !== "ICECREAMMUSIC",
    persons: r.artist
      ? [{ id: "seed-artist", name: r.artist, role: "Исполнитель" }]
      : [],
    upc: createsCopy ? readUpc(r.upc) : r.upc?.trim() || "",
    partnerCode: "",
    // No saved form (a transferred release): the rights are as old as the release, not from this year.
    rightsYear: /^\d{4}(?=-)/u.exec(r.releaseDate)?.[0] ?? releaseYear,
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
      audioUpload: storedAudioRef(track.audioUrl),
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
        // Releases bound from the catalogue keep «rus».
        metadataLanguage: !track.metadataLanguage || track.metadataLanguage === "rus" ? "Русский" : track.metadataLanguage,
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

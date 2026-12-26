"use client";

import * as React from "react";
import { withPersonGroups } from "@/lib/person-groups";
import type { ReleaseChangeRequest } from "@/lib/release-copy-changes";
import { ITUNES_NOT_SOLD, type ItunesSettings } from "@/lib/release-itunes";

export type ReleaseType = "single" | "ep" | "album";
export type ReleaseKind = "standard" | "single_maxi" | "mixtape" | "audiobook";

export interface CoverMeta {
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  dpi?: number;
}

export interface UploadedFileRef {
  storageKey: string;
  url: string;
  fileName?: string;
  contentType?: string;
  sizeBytes?: number;
}

export interface UploadedCoverRef extends UploadedFileRef {
  width?: number;
  height?: number;
}

export interface PersonPlatformProfile {
  platform: string;
  externalId: string;
  name: string;
  url: string;
  imageUrl?: string | null;
}

export interface PersonRole {
  id: string;
  name: string;
  role: string;
  /** Rows of one person with several roles share it; form only, never sent. */
  groupId?: string;
  /** Profiles on platforms the artist marked "Это он" — links to this release are found by them. */
  platformProfiles?: PersonPlatformProfile[];
  /** First release: there are no profiles on platforms yet. */
  isNewArtist?: boolean;
}

/** Строка текста с таймкодами (синхронизация), при необходимости */
export interface SyncedLine {
  begin: number;
  end: number;
  text: string;
}

/** Метаданные одного трека (площадки / отчётность) */
export interface TrackMeta {
  title: string;
  subtitle: string;
  isrc: string;
  partnerCode: string;
  trackPersons: PersonRole[];
  copyrightPct: string;
  relatedRightsPct: string;
  previewStart: string;
  instantGratification: boolean;
  focusTrack: boolean;
  versionExplicit: boolean;
  versionLive: boolean;
  versionCover: boolean;
  versionRemix: boolean;
  versionInstrumental: boolean;
  versionDrugReference: boolean;
  aiAssistanceUsed: boolean;
  aiGeneratedFullTrack: boolean;
  aiGeneratedMusicOnly: boolean;
  aiGeneratedLyricsOnly: boolean;
  aiProcessedTrackOnly: boolean;
  metadataLanguage: string;
  lyrics: string;
  ringtoneDurationSec: string;
  syncedLyricsFile: UploadedFileRef | null;
  ringtoneFile: UploadedFileRef | null;
  videoFile: UploadedFileRef | null;
  /** Видеошот: короткое вертикальное видео вместо обложки (Яндекс Музыка, Spotify). */
  videoShotFile?: UploadedFileRef | null;
  /** Синхронизированные строки (удержание Play → отпускание) */
  syncedLyrics: SyncedLine[];
}

export function emptyTrackMeta(): TrackMeta {
  return {
    title: "",
    subtitle: "",
    isrc: "",
    partnerCode: "",
    trackPersons: [],
    copyrightPct: "0",
    relatedRightsPct: "100",
    previewStart: "00:00",
    instantGratification: false,
    focusTrack: false,
    versionExplicit: false,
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
    metadataLanguage: "",
    lyrics: "",
    ringtoneDurationSec: "",
    syncedLyricsFile: null,
    ringtoneFile: null,
    videoFile: null,
    videoShotFile: null,
    syncedLyrics: []
  };
}

/** Совместимость со старыми черновиками без syncedLyrics и др. полей */
export function normalizeTrackMeta(partial: Partial<TrackMeta>): TrackMeta {
  const base = emptyTrackMeta();
  return {
    ...base,
    ...partial,
    trackPersons: withPersonGroups(partial.trackPersons ?? base.trackPersons),
    syncedLyrics: partial.syncedLyrics ?? base.syncedLyrics
  };
}

export interface TrackFile {
  id: string;
  name: string;
  size: number;
  hasAudio: boolean;
  durationSec?: number;
  durationLabel?: string;
  meta: TrackMeta;
  /** Blob URL загруженного аудио */
  audioUrl?: string;
  /** Локальный файл для submit-flow в текущей сессии, не сериализуется в черновик */
  localAudioFile?: File | null;
  /** Ссылка на загруженный аудиофайл в хранилище */
  audioUpload?: UploadedFileRef | null;
}

export type TerritoryMode = "all" | "selected" | "exclude" | "cis";
export type PlatformMode = "all" | "selected";

export interface WizardData {
  // step 1
  cover: string | null;
  coverUpload: UploadedCoverRef | null;
  coverMeta: CoverMeta | null;
  language: string;
  title: string;
  subtitle: string;
  genre: string;
  subgenre: string;
  type: ReleaseType | null;
  releaseKind: ReleaseKind | null;
  label: string;
  customLabel: boolean;
  persons: PersonRole[];
  upc: string;
  partnerCode: string;
  rightsYear: string;
  preorderDate: string;
  startDate: string;
  releaseDate: string;
  territoryMode: TerritoryMode;
  territoryCountries: string[];
  platformMode: PlatformMode;
  platforms: string[];
  /** The cover was made, in whole or in part, by a neural network. */
  coverAi: boolean;
  /** Null: an older release the artist wasn't asked about, sold in iTunes as usual. */
  itunes: ItunesSettings | null;
  // step 2
  tracks: TrackFile[];
  // step 3
  earlyRussiaStart: boolean;
  realTimeDelivery: boolean;
  yandexPreReleaseDate: string;
  /** VK Музыка / Одноклассники; an empty date means the common start date. */
  vkStartDate: string;
  vkStartTime: string;
  vkPreSave: boolean;
  vkPreSaveDate: string;
  moderatorComment: string;
  priorityRelease: boolean;
  /** Only for an edited copy of an approved release: what the artist changes and why. */
  changeRequest: ReleaseChangeRequest | null;
  /** The release came out through another distributor and moves here with its codes. */
  transfer: { fromDistributor: string; originalReleaseDate: string; keepUntilLive: boolean } | null;
}

const initial: WizardData = {
  cover: null,
  coverUpload: null,
  coverMeta: null,
  language: "",
  title: "",
  subtitle: "",
  genre: "",
  subgenre: "",
  type: null,
  releaseKind: null,
  label: "ICECREAMMUSIC",
  customLabel: false,
  persons: [],
  upc: "",
  partnerCode: "",
  rightsYear: String(new Date().getUTCFullYear()),
  preorderDate: "",
  startDate: "",
  releaseDate: "",
  territoryMode: "all",
  territoryCountries: [],
  platformMode: "all",
  platforms: [],
  coverAi: false,
  itunes: ITUNES_NOT_SOLD,
  tracks: [],
  earlyRussiaStart: false,
  realTimeDelivery: false,
  yandexPreReleaseDate: "",
  vkStartDate: "",
  vkStartTime: "00:00",
  vkPreSave: false,
  vkPreSaveDate: "",
  moderatorComment: "",
  priorityRelease: false,
  changeRequest: null,
  transfer: null
};

export type StepId =
  | "changes"
  | "intro"
  | "cover"
  | "info"
  | "persons"
  | "codes"
  | "stores"
  | "tracks"
  | "lyrics"
  | "extras"
  | "review"
  | "upload";

export type WizardSubmissionMode = "new" | "edit";

interface Ctx {
  data: WizardData;
  set: <K extends keyof WizardData>(key: K, value: WizardData[K]) => void;
  patch: (patch: Partial<WizardData>) => void;
  /** Applies a change to the latest tracks list (safe from async callbacks). */
  updateTracks: (updater: (tracks: TrackFile[]) => TrackFile[]) => void;
  step: StepId;
  setStep: (s: StepId) => void;
  reset: () => void;
  submissionMode: WizardSubmissionMode;
}

const WizardCtx = React.createContext<Ctx | null>(null);

function revokeBlobUrl(url: string | undefined) {
  if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
}

/** Full wizard data from a partial seed, the same way the wizard starts from it. */
export function normalizeWizardSeed(seed?: Partial<WizardData>): WizardData {
  const merged = { ...initial, ...seed };
  return {
    ...merged,
    persons: withPersonGroups(merged.persons),
    coverUpload: merged.coverUpload ?? null,
    tracks: merged.tracks.map((t) => ({
      ...t,
      hasAudio: t.hasAudio ?? true,
      localAudioFile: null,
      audioUpload: t.audioUpload ?? null,
      meta: normalizeTrackMeta(t.meta as Partial<TrackMeta>)
    }))
  };
}

export function WizardProvider({
  children,
  seed,
  submissionMode = "new",
  initialStep
}: {
  children: React.ReactNode;
  seed?: Partial<WizardData>;
  submissionMode?: WizardSubmissionMode;
  initialStep?: StepId;
}) {
  const [data, setData] = React.useState<WizardData>(() => normalizeWizardSeed(seed));
  // An edited copy of an approved release starts by asking what changes.
  // «＋ Видеошот» skips the «what changes» step: the reason is already filled in.
  const firstStep: StepId =
    initialStep === "tracks" ? "tracks" : seed?.changeRequest ? "changes" : initialStep ?? "intro";
  const [step, setStep] = React.useState<StepId>(firstStep);

  const set = React.useCallback(
    <K extends keyof WizardData>(key: K, value: WizardData[K]) => {
      setData((d) => ({ ...d, [key]: value }));
    },
    []
  );

  const patch = React.useCallback((patch: Partial<WizardData>) => {
    setData((d) => ({ ...d, ...patch }));
  }, []);

  const updateTracks = React.useCallback(
    (updater: (tracks: TrackFile[]) => TrackFile[]) => {
      setData((d) => ({ ...d, tracks: updater(d.tracks) }));
    },
    []
  );

  const reset = React.useCallback(() => {
    setData((prev) => {
      for (const t of prev.tracks) revokeBlobUrl(t.audioUrl);
      return normalizeWizardSeed(seed);
    });
    setStep(firstStep);
  }, [firstStep, seed]);

  // Another release remounts the form by its key. New data of the same release (the page asked the
  // server again, say after the contract was signed here) must not throw away what is being typed.
  const startedMode = React.useRef(submissionMode);
  React.useEffect(() => {
    if (startedMode.current === submissionMode) return;
    startedMode.current = submissionMode;
    reset();
  }, [reset, submissionMode]);

  return (
    <WizardCtx.Provider
      value={{ data, set, patch, updateTracks, step, setStep, reset, submissionMode }}
    >
      {children}
    </WizardCtx.Provider>
  );
}

export function useWizard() {
  const ctx = React.useContext(WizardCtx);
  if (!ctx) throw new Error("useWizard must be used inside WizardProvider");
  return ctx;
}

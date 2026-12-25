import { subgenresOf } from "@/lib/genres";
import { z } from "zod";

import {
  allReleasePlatformCodes,
  streamingPlatformCodes
} from "@/lib/release-platforms";
import { checkItunesSettings, itunesSettingsSchema } from "@/lib/release-itunes";
import {
  isAllowedReleasePersonRole,
  isAllowedTrackPersonRole
} from "@/lib/person-roles";
import { RELEASE_CHANGE_AREAS } from "@/lib/release-copy-changes";
import { resolveVkStartDate, validatePreSaveDate } from "@/lib/release-presave";

export const releaseLifecycleStatuses = [
  "draft",
  "pending_verification",
  "moderation",
  "changes_required",
  "approved",
  "distributed",
  "dsp_confirmed",
  "archived",
  "rejected"
] as const;

export type ReleaseLifecycleStatus = (typeof releaseLifecycleStatuses)[number];

export const releaseTypeSchema = z.enum(["single", "ep", "album"]);
export const releaseKindSchema = z.enum([
  "standard",
  "single_maxi",
  "mixtape",
  "audiobook"
]);
export const territoryModeSchema = z.enum(["all", "selected", "exclude", "cis"]);
export const platformModeSchema = z.enum(["all", "selected"]);

function isAcceptableUploadedFileUrl(value: string): boolean {
  const normalized = value.trim();
  if (!normalized) return false;
  if (normalized.startsWith("/api/uploads/object/")) return true;

  try {
    const url = new URL(normalized);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** "Это он": the artist's profile on a platform, picked in the wizard so links are found after release. */
const personPlatformProfileSchema = z.object({
  platform: z.string().trim().max(32),
  externalId: z.string().trim().max(160),
  name: z.string().trim().max(255),
  url: z.string().trim().max(500),
  imageUrl: z.string().trim().max(1000).nullable().optional()
});

const personSchema = z.object({
  name: z.string().trim(),
  role: z.string().trim(),
  platformProfiles: z.array(personPlatformProfileSchema).max(10).optional(),
  isNewArtist: z.boolean().optional()
});

const coverMetaSchema = z.object({
  mimeType: z.string().trim(),
  sizeBytes: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  dpi: z.number().positive().optional()
});

const uploadedFileSchema = z.object({
  storageKey: z.string().trim().min(1),
  url: z.string().trim().refine(isAcceptableUploadedFileUrl, {
    message: "Некорректный URL загруженного файла."
  }),
  fileName: z.string().trim().optional(),
  contentType: z.string().trim().optional(),
  sizeBytes: z.number().int().nonnegative().optional()
});

const uploadedCoverSchema = uploadedFileSchema.extend({
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional()
});

const paymentSnapshotSchema = z.object({
  version: z.literal(1),
  kind: z.literal("subscription_included"),
  plan: z.enum(["STANDARD", "PRO", "ENTERPRISE"]),
  releasesUsedAfterSubmit: z.number().int().positive(),
  releasesLimit: z.number().int().positive().nullable()
});

const trackSchema = z.object({
  fileName: z.string().trim().min(1),
  hasAudio: z.boolean().optional(),
  audioFile: uploadedFileSchema.optional(),
  durationSec: z.number().positive().optional().nullable(),
  title: z.string().trim(),
  subtitle: z.string().trim().optional(),
  isrc: z.string().trim().optional(),
  partnerCode: z.string().trim().optional(),
  metadataLanguage: z.string().trim(),
  trackPersons: z.array(personSchema),
  copyrightPct: z.string().trim().optional(),
  relatedRightsPct: z.string().trim().optional(),
  previewStart: z.string().trim().optional(),
  instantGratification: z.boolean().optional(),
  focusTrack: z.boolean().optional(),
  versionExplicit: z.boolean().optional(),
  versionLive: z.boolean().optional(),
  versionCover: z.boolean().optional(),
  versionRemix: z.boolean().optional(),
  versionInstrumental: z.boolean().optional(),
  versionDrugReference: z.boolean().optional(),
  aiAssistanceUsed: z.boolean().optional(),
  aiGeneratedFullTrack: z.boolean().optional(),
  aiGeneratedMusicOnly: z.boolean().optional(),
  aiGeneratedLyricsOnly: z.boolean().optional(),
  aiProcessedTrackOnly: z.boolean().optional(),
  lyrics: z.string().trim().optional(),
  ringtoneDurationSec: z.string().trim().optional(),
  syncedLyricsFile: uploadedFileSchema.optional(),
  ringtoneFile: uploadedFileSchema.optional(),
  videoFile: uploadedFileSchema.optional(),
  // Legacy aliases kept for backward compatibility with older submissions/admin mappings.
  textFile: uploadedFileSchema.optional(),
  karaokeFile: uploadedFileSchema.optional(),
  videoShotFile: uploadedFileSchema.optional(),
  videoClipFile: uploadedFileSchema.optional()
});

/**
 * A release that already came out through another distributor: it keeps its UPC and every ISRC, so
 * the stores join it with the old one (streams, playlists, statistics stay). The artist takes the
 * old one down only after ours is live.
 */
export const releaseTransferSchema = z.object({
  fromDistributor: z.string().trim().max(80),
  originalReleaseDate: z.string().trim(),
  keepUntilLive: z.boolean()
});
export type ReleaseTransfer = z.infer<typeof releaseTransferSchema>;

/**
 * Moving a release from another distributor with its old UPC/ISRC. Hidden until Zvonko's procedure
 * for incoming transfers is agreed: the wizard does not show it and a release carrying it is refused
 * (wizard drafts and the partner API alike). Set to true to bring it all back.
 */
export const RELEASE_TRANSFER_ENABLED = false;

export const RELEASE_TRANSFER_DISTRIBUTORS = [
  "Believe",
  "ONErpm",
  "FreshTunes",
  "Zvonko Digital",
  "Sound Space",
  "DistroKid",
  "TuneCore",
  "CD Baby",
  "RouteNote",
  "Amuse",
  "Другой"
] as const;

export const releaseSubmissionDataSchema = z.object({
  cover: z.string().nullable(),
  coverUpload: uploadedCoverSchema.nullable().optional(),
  coverMeta: coverMetaSchema.nullable().optional(),
  language: z.string().trim(),
  title: z.string().trim(),
  subtitle: z.string().trim().optional(),
  genre: z.string().trim(),
  subgenre: z.string().trim().optional(),
  type: releaseTypeSchema.nullable(),
  releaseKind: releaseKindSchema.nullable().optional(),
  label: z.string().trim(),
  persons: z.array(personSchema),
  upc: z.string().trim().optional(),
  partnerCode: z.string().trim().optional(),
  rightsYear: z.string().trim().optional(),
  preorderDate: z.string().trim(),
  startDate: z.string().trim(),
  releaseDate: z.string().trim(),
  territoryMode: territoryModeSchema,
  territoryCountries: z.array(z.string().trim()),
  platformMode: platformModeSchema.optional(),
  platforms: z.array(z.string().trim()).optional(),
  /** The cover was made, in whole or in part, by a neural network. */
  coverAi: z.boolean().optional(),
  /** Null: sent before the artist was asked, sold in iTunes as usual. */
  itunes: itunesSettingsSchema.nullable().optional(),
  tracks: z.array(trackSchema),
  paymentSnapshot: paymentSnapshotSchema.optional(),
  moderatorComment: z.string().trim().optional(),
  earlyRussiaStart: z.boolean().optional(),
  realTimeDelivery: z.boolean().optional(),
  yandexPreReleaseDate: z.string().trim().optional(),
  /** VK Музыка / Одноклассники: own start date (empty = common start date), start hour, pre-save. */
  vkStartDate: z.string().trim().optional(),
  vkStartTime: z.string().trim().optional(),
  vkPreSave: z.boolean().optional(),
  vkPreSaveDate: z.string().trim().optional(),
  priorityRelease: z.boolean().optional(),
  /** Moved here from another distributor with its codes kept. */
  transfer: releaseTransferSchema.nullable().optional(),
  /** Edited copy of an approved release: what the artist says they change and why. */
  changeRequest: z
    .object({
      areas: z.array(z.enum(RELEASE_CHANGE_AREAS)),
      comment: z.string().trim()
    })
    .optional()
});

export const releaseSubmitRequestSchema = z.object({
  mode: z.enum(["new", "edit"]),
  releaseId: z.string().trim().min(1).optional(),
  currentStatus: z.enum(releaseLifecycleStatuses).optional(),
  moderationStarted: z.boolean().optional(),
  data: releaseSubmissionDataSchema
});

export type ReleaseType = z.infer<typeof releaseTypeSchema>;
export type ReleaseKind = z.infer<typeof releaseKindSchema>;
export type ReleaseSubmissionData = z.infer<typeof releaseSubmissionDataSchema>;

export interface ReleaseValidationIssue {
  code: string;
  field: string;
  message: string;
}

export type ReleaseValidationStepKey =
  | "release_info"
  | "tracks"
  | "stores"
  | "pricing";

export type ReleaseValidationErrorsByStep = Record<
  ReleaseValidationStepKey,
  ReleaseValidationIssue[]
>;

export interface EditPermissionResult {
  allowed: boolean;
  message?: string;
  requiresCancellation?: boolean;
  createsModerationCopy?: boolean;
}

export function mapReleaseValidationStep(field: string): ReleaseValidationStepKey {
  if (
    field === "tracks" ||
    field.startsWith("tracks.") ||
    field === "tracks.audio_file"
  ) {
    return "tracks";
  }

  if (
    field === "selected_stores" ||
    field === "streaming_requires_audio" ||
    field === "platforms" ||
    field === "itunes"
  ) {
    return "stores";
  }

  if (
    field === "selected_options" ||
    field === "payment_required" ||
    field.startsWith("pricing.")
  ) {
    return "pricing";
  }

  return "release_info";
}

export function groupReleaseValidationIssuesByStep(
  issues: ReleaseValidationIssue[]
): ReleaseValidationErrorsByStep {
  const grouped: ReleaseValidationErrorsByStep = {
    release_info: [],
    tracks: [],
    stores: [],
    pricing: []
  };

  for (const issue of issues) {
    grouped[mapReleaseValidationStep(issue.field)].push(issue);
  }

  return grouped;
}

const coverMimeTypes = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif"
]);
const trackAudioMimeTypes = new Set([
  "audio/wav",
  "audio/x-wav",
  "audio/flac"
]);
const coverMinSidePx = 1400;
const coverMaxSidePx = 6000;
const coverMaxBytes = 20 * 1024 * 1024;

const upcPattern = /^\d{12,14}$/u;
const isrcPattern = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/u;
const previewStartPattern = /^([0-5]?\d):([0-5]\d)$/u;

interface PersonRoleLike {
  role: string;
}

function parseDateInput(input: string): Date | null {
  const normalized = input.trim();
  if (!normalized) return null;

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(normalized);
  if (iso) {
    const date = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const ru = /^(\d{2})\.(\d{2})\.(\d{4})$/u.exec(normalized);
  if (ru) {
    const date = new Date(`${ru[3]}-${ru[2]}-${ru[1]}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  return null;
}

function parsePercent(value: string | undefined): number | null {
  if (!value) return null;
  const normalized = value.replace(",", ".").trim();
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function pushIssue(
  issues: ReleaseValidationIssue[],
  code: string,
  field: string,
  message: string
) {
  issues.push({ code, field, message });
}

function isAuthorRole(role: string): boolean {
  const normalized = role.toLowerCase();
  return normalized.includes("автор") || normalized.includes("author");
}

function normalizeRole(role: string): string {
  return role.trim().toLowerCase().replace(/\s+/gu, " ");
}

function isMusicAuthorRole(role: string): boolean {
  const normalized = normalizeRole(role);
  return (
    normalized === "автор музыки" ||
    normalized.includes("music author") ||
    normalized.includes("composer")
  );
}

function isLyricsAuthorRole(role: string): boolean {
  const normalized = normalizeRole(role);
  return (
    normalized === "автор слов" ||
    normalized === "автор текста" ||
    normalized.includes("lyrics author") ||
    normalized.includes("lyricist")
  );
}

export function getTrackAuthorCoverage(trackPersons: PersonRoleLike[]): {
  hasMusicAuthor: boolean;
  hasLyricsAuthor: boolean;
} {
  return {
    hasMusicAuthor: trackPersons.some((person) =>
      isMusicAuthorRole(person.role)
    ),
    hasLyricsAuthor: trackPersons.some((person) =>
      isLyricsAuthorRole(person.role)
    )
  };
}

function isMainArtistRole(role: string): boolean {
  const normalized = role.toLowerCase();
  return normalized.includes("исполн") || normalized.includes("artist");
}

function isValidLegalName(value: string): boolean {
  const parts = value
    .split(/\s+/u)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length >= 2;
}

function normalizeIsrc(value: string): string {
  return value.replace(/[-\s]/gu, "").toUpperCase();
}

function hasStreamingPlatforms(platforms: string[]): boolean {
  return platforms.some((platformCode) =>
    streamingPlatformCodes.includes(platformCode)
  );
}

function normalizePlatforms(data: ReleaseSubmissionData): string[] {
  if (data.platformMode === "selected") {
    return data.platforms ?? [];
  }
  return allReleasePlatformCodes;
}

export function getFocusTrackLimit(params: {
  releaseType: ReleaseType | null;
  releaseKind: ReleaseKind | null;
  trackCount: number;
}): number {
  const { releaseType, releaseKind, trackCount } = params;

  if (
    releaseType === "single" ||
    releaseKind === "single_maxi" ||
    releaseKind === "audiobook"
  ) {
    return 0;
  }

  if (trackCount < 3) return 0;
  if (trackCount <= 4) return 1;
  if (trackCount <= 10) return 2;
  return 3;
}

export function validateReleaseSubmission(data: ReleaseSubmissionData): ReleaseValidationIssue[] {
  const issues: ReleaseValidationIssue[] = [];

  if (!data.cover) {
    pushIssue(issues, "required", "cover", "Загрузите обложку релиза.");
  }

  if (data.cover) {
    if (!data.coverMeta) {
      pushIssue(
        issues,
        "required",
        "coverMeta",
        "Не удалось определить параметры обложки. Перезагрузите файл обложки." 
      );
    } else {
      if (!coverMimeTypes.has(data.coverMeta.mimeType.toLowerCase())) {
        pushIssue(
          issues,
          "invalid",
          "cover",
          "Обложка должна быть в формате JPG, PNG, WEBP или GIF."
        );
      }

      if (data.coverMeta.sizeBytes > coverMaxBytes) {
        pushIssue(
          issues,
          "invalid",
          "cover",
          "Размер обложки не должен превышать 20 МБ."
        );
      }

      if (
        data.coverMeta.width < coverMinSidePx ||
        data.coverMeta.height < coverMinSidePx
      ) {
        pushIssue(
          issues,
          "invalid",
          "cover",
          "Минимальное разрешение обложки — 1400×1400 px."
        );
      }

      if (
        data.coverMeta.width > coverMaxSidePx ||
        data.coverMeta.height > coverMaxSidePx
      ) {
        pushIssue(
          issues,
          "invalid",
          "cover",
          "Максимальное разрешение обложки — 6000×6000 px."
        );
      }

      if (data.coverMeta.dpi != null && data.coverMeta.dpi < 72) {
        pushIssue(
          issues,
          "invalid",
          "cover",
          "Разрешение обложки должно быть не менее 72 dpi."
        );
      }
    }
  }

  if (!data.language) {
    pushIssue(issues, "required", "language", "Укажите язык метаданных.");
  }

  if (!data.title) {
    pushIssue(issues, "required", "title", "Укажите название релиза.");
  }

  if (!data.genre) {
    pushIssue(issues, "required", "genre", "Выберите жанр релиза.");
  }

  if (!data.type) {
    pushIssue(issues, "required", "type", "Выберите тип релиза.");
  }

  // Some genres have a subgenre of the same name in the list («Soundtrack»): that one is a real choice.
  if (data.subgenre && data.subgenre.toLowerCase() === data.genre.toLowerCase() && !subgenresOf(data.genre)?.includes(data.subgenre)) {
    pushIssue(
      issues,
      "invalid",
      "subgenre",
      "Поджанр должен отличаться от основного жанра."
    );
  }

  if (!data.label) {
    pushIssue(issues, "required", "label", "Укажите название лейбла.");
  }

  if (data.persons.length === 0) {
    pushIssue(
      issues,
      "required",
      "persons",
      "Добавьте минимум одного участника релиза (персона и роль)."
    );
  }

  if (
    data.persons.some(
      (person) => person.name.trim().length === 0 || person.role.trim().length === 0
    )
  ) {
    pushIssue(
      issues,
      "invalid",
      "persons",
      "Для каждой персоны заполните имя и роль."
    );
  }

  if (data.persons.some((person) => !isAllowedReleasePersonRole(person.role))) {
    pushIssue(
      issues,
      "invalid",
      "persons",
      "Для персоны указана недопустимая роль. Используйте роли из списка: Исполнитель, feat., Remixer."
    );
  }

  if (!data.persons.some((person) => isMainArtistRole(person.role))) {
    pushIssue(
      issues,
      "required",
      "persons",
      "Добавьте хотя бы одного исполнителя в разделе «Персоны и роли»."
    );
  }

  data.persons.forEach((person) => {
    if (isAuthorRole(person.role) && !isValidLegalName(person.name)) {
      pushIssue(
        issues,
        "invalid",
        "persons",
        "Для ролей автора укажите фактические имя и фамилию."
      );
    }
  });

  if (data.upc && !upcPattern.test(data.upc)) {
    pushIssue(
      issues,
      "invalid",
      "upc",
      "UPC должен содержать от 12 до 14 цифр."
    );
  }

  const rightsYearRaw = data.rightsYear?.trim() ?? "";
  if (!rightsYearRaw) {
    pushIssue(
      issues,
      "required",
      "rightsYear",
      "Укажите год получения прав на релиз."
    );
  } else if (!/^\d{4}$/u.test(rightsYearRaw)) {
    pushIssue(
      issues,
      "invalid",
      "rightsYear",
      "Год получения прав должен быть в формате YYYY."
    );
  } else {
    const rightsYear = Number(rightsYearRaw);
    const currentYear = new Date().getUTCFullYear();
    if (rightsYear < 1900 || rightsYear > currentYear + 1) {
      pushIssue(
        issues,
        "invalid",
        "rightsYear",
        "Укажите корректный год получения прав."
      );
    }
  }

  const releaseDate = parseDateInput(data.releaseDate);
  if (!releaseDate) {
    pushIssue(issues, "required", "releaseDate", "Укажите корректную дату релиза.");
  }

  const startDate = parseDateInput(data.startDate);
  if (!startDate) {
    pushIssue(issues, "required", "startDate", "Укажите корректную дату старта.");
  }

  const preorderDate = parseDateInput(data.preorderDate);
  if (!preorderDate) {
    pushIssue(
      issues,
      "required",
      "preorderDate",
      "Укажите корректную дату предзаказа. Если предзаказ не нужен, поставьте дату старта."
    );
  }

  if (releaseDate && startDate && releaseDate.getTime() > startDate.getTime()) {
    pushIssue(
      issues,
      "invalid",
      "releaseDate",
      "Дата релиза не должна быть позже даты старта на площадках."
    );
  }

  if (preorderDate && startDate && preorderDate.getTime() > startDate.getTime()) {
    pushIssue(
      issues,
      "invalid",
      "preorderDate",
      "Дата предзаказа не может быть позже даты старта."
    );
  }

  // Pre-save: by default 7 days before the start, at the latest 2 days before it.
  if (data.yandexPreReleaseDate?.trim()) {
    const message = validatePreSaveDate({
      preSaveDate: data.yandexPreReleaseDate,
      startDate: data.startDate,
      platform: "Яндекс Музыки"
    });
    if (message) pushIssue(issues, "invalid", "yandexPreReleaseDate", message);
  }

  if (data.vkPreSave) {
    const message = validatePreSaveDate({
      preSaveDate: data.vkPreSaveDate,
      startDate: resolveVkStartDate(data),
      platform: "VK Музыки"
    });
    if (message) pushIssue(issues, "invalid", "vkPreSaveDate", message);
  }

  if (data.vkStartDate?.trim() && !parseDateInput(data.vkStartDate)) {
    pushIssue(issues, "invalid", "vkStartDate", "Укажите корректную дату старта для VK Музыки.");
  }

  if (data.vkStartTime?.trim() && !/^([01]\d|2[0-3]):00$/u.test(data.vkStartTime.trim())) {
    pushIssue(issues, "invalid", "vkStartTime", "Выберите час старта для VK Музыки из списка.");
  }

  if (
    (data.territoryMode === "selected" || data.territoryMode === "exclude") &&
    data.territoryCountries.length === 0
  ) {
    pushIssue(
      issues,
      "required",
      "territoryCountries",
      "Для выбранного режима территорий добавьте минимум одну страну."
    );
  }

  if (new Set(data.territoryCountries).size !== data.territoryCountries.length) {
    pushIssue(
      issues,
      "invalid",
      "territoryCountries",
      "Список территорий содержит дубли."
    );
  }

  if (data.platformMode === "selected" && (data.platforms?.length ?? 0) === 0) {
    pushIssue(
      issues,
      "required",
      "selected_stores",
      "Выберите хотя бы одну площадку."
    );
  }

  const selectedPlatforms = normalizePlatforms(data);
  const unsupportedPlatforms = selectedPlatforms.filter(
    (platformCode) => !allReleasePlatformCodes.includes(platformCode)
  );

  if (unsupportedPlatforms.length > 0) {
    pushIssue(
      issues,
      "invalid",
      "selected_stores",
      "В списке площадок найдены неподдерживаемые значения."
    );
  }

  if (data.itunes && selectedPlatforms.includes("apple_music")) {
    for (const message of checkItunesSettings(data.itunes, { type: data.type, trackCount: data.tracks.length })) {
      pushIssue(issues, "invalid", "itunes", message);
    }
  }

  if (data.tracks.length === 0) {
    pushIssue(issues, "required", "tracks", "Добавьте минимум один трек в релиз.");
  }

  const audioTracks = data.tracks.filter((track) => track.hasAudio !== false);

  if (audioTracks.length === 0 && hasStreamingPlatforms(selectedPlatforms)) {
    pushIssue(
      issues,
      "forbidden",
      "tracks.audio_file",
      "Добавьте аудиофайл хотя бы к одному треку или уберите стриминговые площадки."
    );
  }

  data.tracks.forEach((track, index) => {
    const prefix = `tracks.${index}`;

    if (!track.title.trim()) {
      pushIssue(
        issues,
        "required",
        `${prefix}.title`,
        `Заполните название трека №${index + 1}.`
      );
    }

    if (!track.metadataLanguage.trim()) {
      pushIssue(
        issues,
        "required",
        `${prefix}.metadataLanguage`,
        `Укажите язык метаданных для трека №${index + 1}.`
      );
    }

    if (track.trackPersons.length === 0) {
      pushIssue(
        issues,
        "required",
        `${prefix}.trackPersons`,
        `Добавьте участников для трека №${index + 1}.`
      );
    }

    if (
      track.trackPersons.some(
        (person) => person.name.trim().length === 0 || person.role.trim().length === 0
      )
    ) {
      pushIssue(
        issues,
        "invalid",
        `${prefix}.trackPersons`,
        `Укажите имя и роль для всех участников трека №${index + 1}.`
      );
    }

    if (track.trackPersons.some((person) => !isAllowedTrackPersonRole(person.role))) {
      pushIssue(
        issues,
        "invalid",
        `${prefix}.trackPersons`,
        `В треке №${index + 1} указана недопустимая роль персоны. Выберите роль из списка в форме.`
      );
    }

    const authorCoverage = getTrackAuthorCoverage(track.trackPersons);
    if (!authorCoverage.hasMusicAuthor || !authorCoverage.hasLyricsAuthor) {
      const message =
        !authorCoverage.hasMusicAuthor && !authorCoverage.hasLyricsAuthor
          ? `Для трека №${index + 1} добавьте автора музыки и автора слов.`
          : !authorCoverage.hasMusicAuthor
            ? `Для трека №${index + 1} добавьте автора музыки.`
            : `Для трека №${index + 1} добавьте автора слов.`;
      pushIssue(issues, "required", `${prefix}.trackPersons`, message);
    }

    track.trackPersons.forEach((person) => {
      if (isAuthorRole(person.role) && !isValidLegalName(person.name)) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.trackPersons`,
          `Для автора в треке №${index + 1} укажите фактические имя и фамилию.`
        );
      }
    });

    if (track.isrc) {
      const normalizedIsrc = normalizeIsrc(track.isrc);
      if (!isrcPattern.test(normalizedIsrc)) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.isrc`,
          `ISRC трека №${index + 1} должен быть в формате CCXXXYYNNNNN.`
        );
      }
    }

    const copyrightPct = parsePercent(track.copyrightPct);
    if (copyrightPct == null) {
      pushIssue(
        issues,
        "required",
        `${prefix}.copyrightPct`,
        `Укажите процент авторских прав для трека №${index + 1}.`
      );
    } else {
      if (copyrightPct < 0) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.copyrightPct`,
          `Процент авторских прав трека №${index + 1} должен быть от 0 до 100.`
        );
      }
      if (copyrightPct > 100) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.copyrightPct`,
          "Доля не может быть больше 100%"
        );
      }
      if (track.trackPersons.length > 1 && copyrightPct !== 100) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.copyrightPct`,
          `Сумма долей по © для трека №${index + 1} должна быть ровно 100%.`
        );
      }
    }

    const relatedRightsPct = parsePercent(track.relatedRightsPct ?? "100");
    if (relatedRightsPct == null) {
      pushIssue(
        issues,
        "required",
        `${prefix}.relatedRightsPct`,
        `Укажите процент смежных прав для трека №${index + 1}.`
      );
    } else {
      if (relatedRightsPct < 0) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.relatedRightsPct`,
          `Процент смежных прав трека №${index + 1} должен быть от 0 до 100.`
        );
      }
      if (relatedRightsPct > 100) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.relatedRightsPct`,
          "Доля не может быть больше 100%"
        );
      }
      if (track.trackPersons.length > 1 && relatedRightsPct !== 100) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.relatedRightsPct`,
          `Сумма долей по ℗ для трека №${index + 1} должна быть ровно 100%.`
        );
      }
    }

    if (track.previewStart?.trim()) {
      if (!previewStartPattern.test(track.previewStart.trim())) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.previewStart`,
          `Начало предпрослушивания трека №${index + 1} укажите в формате MM:SS.`
        );
      }
    }

    if (track.ringtoneDurationSec?.trim()) {
      const ringtoneDuration = Number(track.ringtoneDurationSec.replace(",", "."));
      if (!Number.isFinite(ringtoneDuration)) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.ringtoneDurationSec`,
          `Длительность рингтона для трека №${index + 1} должна быть числом в секундах.`
        );
      } else if (ringtoneDuration < 5 || ringtoneDuration > 29.99) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.ringtoneDurationSec`,
          `Длительность рингтона для трека №${index + 1} должна быть от 5 до 29.99 секунд.`
        );
      }
    }

    if (track.hasAudio !== false && !track.audioFile) {
      pushIssue(
        issues,
        "required",
        `${prefix}.audioFile`,
        `Загрузите аудиофайл для трека №${index + 1}.`
      );
    }

    if (track.audioFile?.contentType && !trackAudioMimeTypes.has(track.audioFile.contentType.toLowerCase())) {
      pushIssue(
        issues,
        "invalid",
        `${prefix}.audioFile`,
        `Аудиофайл трека №${index + 1} должен быть WAV, FLAC, MP3, AAC, M4A или AIFF.`
      );
    }

    if (track.audioFile?.fileName) {
      const normalizedFileName = track.audioFile.fileName.trim().toLowerCase();
      if (normalizedFileName && !/\.(wav|flac)$/u.test(normalizedFileName)) {
        pushIssue(
          issues,
          "invalid",
          `${prefix}.audioFile`,
          `Аудиофайл трека №${index + 1} должен быть WAV, FLAC, MP3, AAC, M4A или AIFF.`
        );
      }
    }

    if (track.hasAudio !== false && (!track.durationSec || track.durationSec <= 0)) {
      pushIssue(
        issues,
        "required",
        `${prefix}.durationSec`,
        `Не удалось определить длительность аудио трека №${index + 1}. Перезагрузите файл.`
      );
    }
  });

  const releaseType = data.type;
  const audioTrackCount = audioTracks.length;
  const totalDuration = audioTracks.reduce((sum, track) => sum + (track.durationSec ?? 0), 0);

  if (releaseType === "single" && audioTrackCount > 0) {
    if (audioTracks.some((track) => (track.durationSec ?? 0) > 600)) {
      pushIssue(
        issues,
        "invalid",
        "type",
        "В типе Single каждый трек должен быть не длиннее 10 минут."
      );
    }
  }

  void releaseType;
  void audioTrackCount;
  void totalDuration;

  if (data.releaseKind === "single_maxi") {
    if (data.tracks.length < 2 || data.tracks.length > 3) {
      pushIssue(
        issues,
        "invalid",
        "releaseKind",
        "Single Maxi должен содержать от 2 до 3 треков."
      );
    }
  }

  if (data.releaseKind === "audiobook" && totalDuration > 7200) {
    pushIssue(
      issues,
      "invalid",
      "releaseKind",
      "Аудиокнига не должна превышать 120 минут."
    );
  }

  const instantCount = data.tracks.filter((track) => Boolean(track.instantGratification)).length;
  if (instantCount > 0) {
    const maxInstantTracks = Math.max(1, Math.floor(data.tracks.length / 2));
    if (instantCount > maxInstantTracks) {
      pushIssue(
        issues,
        "invalid",
        "tracks",
        "Instant Gratification: в предзаказе может быть открыто не более 50% треков релиза."
      );
    }
  }

  const focusCount = data.tracks.filter((track) => Boolean(track.focusTrack)).length;
  const focusLimit = getFocusTrackLimit({
    releaseType: data.type,
    releaseKind: data.releaseKind ?? null,
    trackCount: data.tracks.length
  });

  if (focusCount > focusLimit) {
    const message =
      focusLimit === 0
        ? "Focus track недоступен для выбранного типа/вида релиза."
        : `Превышен лимит Focus track: доступно ${focusLimit}.`;
    pushIssue(issues, "invalid", "tracks", message);
  }

  if (data.transfer && !RELEASE_TRANSFER_ENABLED) {
    pushIssue(issues, "invalid", "transfer", "Перенос релизов от другого дистрибьютора пока недоступен. Снимите отметку о переносе или напишите в поддержку.");
  } else {
    issues.push(...validateReleaseTransfer(data));
  }
  return issues;
}

/** Shown when a moderator took the release in work ("Взять в работу"): see release-moderation-claim. */
export const RELEASE_MODERATION_CLAIMED_MESSAGE =
  "Релиз уже проверяет модератор. Изменить его можно будет после проверки.";

export function canEditRelease(params: {
  status: ReleaseLifecycleStatus;
  moderationStarted?: boolean;
  /** A moderator took the release in work: nothing changes until their decision. */
  claimedByModerator?: boolean;
  /** Sent but not paid («Ожидает оплаты»): it is held out of the moderation queue. */
  awaitingPayment?: boolean;
}): EditPermissionResult {
  const { status } = params;

  if (status === "moderation" && params.claimedByModerator) {
    return { allowed: false, message: RELEASE_MODERATION_CLAIMED_MESSAGE };
  }

  // Nobody reviews an unpaid release yet, so the artist may still fix it or add a partner code.
  if (status === "moderation" && params.awaitingPayment) {
    return { allowed: true };
  }

  if (status === "archived") {
    return {
      allowed: false,
      message: "Архивный релиз нельзя редактировать."
    };
  }

  if (status === "moderation") {
    return {
      allowed: false,
      requiresCancellation: !params.moderationStarted,
      message: params.moderationStarted
        ? "Редактирование недоступно: релиз уже на проверке у модератора."
        : "Сначала отмените модерацию, чтобы редактировать релиз."
    };
  }

  if (status === "approved" || status === "distributed" || status === "dsp_confirmed") {
    return {
      allowed: true,
      createsModerationCopy: true
    };
  }

  return { allowed: true };
}

export function canCancelModeration(params: {
  status: ReleaseLifecycleStatus;
  moderationStarted?: boolean;
  claimedByModerator?: boolean;
}): EditPermissionResult {
  const { status, moderationStarted = false } = params;

  if (status === "moderation" && params.claimedByModerator) {
    return { allowed: false, message: RELEASE_MODERATION_CLAIMED_MESSAGE };
  }

  if (status !== "moderation") {
    return {
      allowed: false,
      message: "Отменить можно только релиз со статусом «На модерации»."
    };
  }

  if (moderationStarted) {
    return {
      allowed: false,
      message:
        "Отмена недоступна: модератор уже начал проверку релиза."
    };
  }

  return { allowed: true };
}


/** A transfer keeps the old codes, so they must all be there, and the old release must stay up for now. */
export function validateReleaseTransfer(data: Pick<ReleaseSubmissionData, "transfer" | "upc" | "tracks">, now = new Date()): ReleaseValidationIssue[] {
  const transfer = data.transfer;
  if (!transfer) return [];
  const issues: ReleaseValidationIssue[] = [];
  if (!transfer.fromDistributor.trim()) pushIssue(issues, "required", "transfer.fromDistributor", "Перенос: укажите, у какого дистрибьютора релиз выходил раньше.");
  const original = /^\d{4}-\d{2}-\d{2}$/u.test(transfer.originalReleaseDate) ? new Date(`${transfer.originalReleaseDate}T00:00:00Z`) : null;
  if (!original || Number.isNaN(original.getTime())) pushIssue(issues, "required", "transfer.originalReleaseDate", "Перенос: укажите дату первого выхода релиза.");
  else if (original.getTime() > now.getTime()) pushIssue(issues, "invalid", "transfer.originalReleaseDate", "Перенос: дата первого выхода не может быть в будущем.");
  if (!data.upc?.trim()) pushIssue(issues, "required", "upc", "Перенос: укажите UPC релиза у прошлого дистрибьютора — иначе площадки создадут новый релиз и статистика начнётся с нуля.");
  data.tracks.forEach((track, index) => {
    if (!track.isrc?.trim()) pushIssue(issues, "required", `tracks.${index}.isrc`, `Перенос: укажите ISRC трека №${index + 1} — его можно найти в кабинете прошлого дистрибьютора.`);
  });
  if (!transfer.keepUntilLive) pushIssue(issues, "required", "transfer.keepUntilLive", "Перенос: подтвердите, что не удалите релиз у прошлого дистрибьютора, пока он не появится через нас.");
  return issues;
}

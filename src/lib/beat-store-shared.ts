import type { BeatDeliveryKind, License, LicenseTerms } from "./partner-showcase-schema";

/** Files of a beat: a tagged preview that plays on the showcase, and the files a buyer gets. */
export const BEAT_FILE_KINDS = ["preview", "mp3", "wav", "trackout"] as const;
export type BeatFileKind = (typeof BEAT_FILE_KINDS)[number];

export const BEAT_FILE_LABELS: Record<BeatFileKind, string> = {
  preview: "Превью с тегом (MP3)",
  mp3: "MP3 без тега",
  wav: "WAV",
  trackout: "Трек-аут (ZIP)"
};

export const BEAT_FILE_EXTENSIONS: Record<BeatFileKind, "mp3" | "wav" | "zip"> = {
  preview: "mp3",
  mp3: "mp3",
  wav: "wav",
  trackout: "zip"
};

/** Where the showcase plays a beat's tagged preview from. */
export function beatPreviewPath(beatId: string) {
  return `/api/beats/${beatId}/preview.mp3`;
}

export const DOWNLOAD_DAYS = 7;
export const DOWNLOADS_PER_FILE = 5;
/** A buyer may report a missing delivery a day after the request. */
export const COMPLAINT_AFTER_HOURS = 24;

export type BeatFileInfo = { name: string; size: number };

export type BeatSaleStatus = "pending" | "delivered";
export type BeatComplaint = { at: string; note: string; status: "open" | "resolved"; resolvedAt?: string };

/** What a buyer sees on the order page and what the partner and the admin see on the request. */
export type BeatSaleView = {
  requestId: string;
  number: string;
  beatTitle: string;
  license: { title: string; amount: number; exclusive: boolean; files: BeatDeliveryKind[] };
  status: BeatSaleStatus;
  createdAt: string;
  deliveredAt: string | null;
  deliveredBy: "partner" | "admin" | null;
  expiresAt: string | null;
  complaint: BeatComplaint | null;
};

const DEFAULT_TERMS: LicenseTerms = { songs: 1, copies: 0, years: 0, credit: false, sync: true, performance: true };

export function licenseTerms(license: Pick<License, "terms">): LicenseTerms {
  return { ...DEFAULT_TERMS, ...license.terms };
}

/** Files a licence gives: as the partner set them, else WAV and MP3, and the trackout with full rights. */
export function licenseFiles(license: Pick<License, "files" | "exclusive">): BeatDeliveryKind[] {
  if (license.files?.length) return [...new Set(license.files)];
  return license.exclusive ? ["mp3", "wav", "trackout"] : ["mp3", "wav"];
}

export function formatBytes(size: number) {
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(size >= 100 * 1024 * 1024 ? 0 : 1).replace(".", ",")} МБ`;
  return `${Math.max(1, Math.round(size / 1024))} КБ`;
}

/**
 * Rules a partner accepts before putting beats on sale. Draft for a lawyer's review; a change in meaning
 * should ask partners to accept again.
 */
export const BEAT_SALE_RULES = [
  "Вы продаёте биты от своего имени и сами принимаете оплату от покупателя. ICECREAMMUSIC не принимает платежи за биты и не является стороной договора между вами и покупателем.",
  "Вы подтверждаете, что являетесь автором бита или обладаете правами на него, вправе выдавать лицензии на условиях, указанных на витрине, и что ФИО автора у бита указаны верно — они попадают в договор с покупателем.",
  "Загружая файлы бита, вы поручаете ICECREAMMUSIC хранить их и выдавать покупателю по личной ссылке после того, как вы подтвердите оплату кнопкой «Оплачено — выдать файлы».",
  "Если покупатель сообщил, что оплатил лицензию, и представил подтверждение оплаты, а вы не ответили в течение 3 дней, ICECREAMMUSIC вправе от вашего имени выдать ему файлы и договор по оплаченной лицензии.",
  "Если подтвердится, что вы получили оплату и не выдали файлы, ICECREAMMUSIC вправе приостановить вашу витрину, а при повторном нарушении — отключить продажу битов."
] as const;

/** Beats one partner can have on sale at a time. */
export const MAX_BEATS = 25;

/**
 * The partner's beat store settings, kept apart from the moderated showcase so that licence changes show at once:
 * platform_settings key `beat_store:<partnerId>`.
 */
export type BeatStoreSettings = { licenses: License[]; licensor: string; rulesAcceptedAt: string | null };
export const beatSettingsKey = (partnerId: string) => `beat_store:${partnerId}`;

/** A beat as the cabinet lists it. */
export type BeatRow = {
  id: string;
  title: string;
  coverUrl: string;
  author: string;
  genre: string;
  bpm: number | null;
  musicalKey: string;
  url: string;
  addedAt: string;
  files: Partial<Record<BeatFileKind, BeatFileInfo>>;
  soldOut: boolean;
};

/** Pay-as-you-go release price: a base fee plus per-track extras.
 * Subscribers within their release quota never reach this price. */
export const RELEASE_BASE_PRICE_RUB = 449;
export const RELEASE_LYRICS_PRICE_RUB = 75;
export const RELEASE_KARAOKE_PRICE_RUB = 75;
export const RELEASE_VIDEO_PRICE_RUB = 150;
export const RELEASE_VIDEO_SHOT_PRICE_RUB = 150;

export interface ReleasePricingTrack {
  text?: string | null;
  text_sync?: string | null;
  video?: string | null;
  video_shot?: string | null;
}

export type ReleasePriceExtraKind = "lyrics" | "karaoke" | "video" | "videoShot";

export interface ReleasePriceLine {
  kind: "base" | ReleasePriceExtraKind;
  label: string;
  unitRub: number;
  count: number;
  amountRub: number;
}

export interface ReleasePrice {
  lines: ReleasePriceLine[];
  totalRub: number;
}

const filled = (value: string | null | undefined) => Boolean(value?.trim());

/**
 * A video shot of its own: the vertical loop shown instead of the cover. Releases sent before
 * the clip and the video shot were split carry the same file in both columns; that is one clip.
 */
export function hasSeparateVideoShot(track: ReleasePricingTrack): boolean {
  return filled(track.video_shot) && track.video_shot?.trim() !== track.video?.trim();
}

export const RELEASE_EXTRAS: ReadonlyArray<{
  kind: ReleasePriceExtraKind;
  label: string;
  unitRub: number;
  has: (track: ReleasePricingTrack) => boolean;
}> = [
  { kind: "lyrics", label: "Текст трека", unitRub: RELEASE_LYRICS_PRICE_RUB, has: (t) => filled(t.text) },
  { kind: "karaoke", label: "Караоке (TTML)", unitRub: RELEASE_KARAOKE_PRICE_RUB, has: (t) => filled(t.text_sync) },
  { kind: "video", label: "Клип", unitRub: RELEASE_VIDEO_PRICE_RUB, has: (t) => filled(t.video) },
  { kind: "videoShot", label: "Видеошот", unitRub: RELEASE_VIDEO_SHOT_PRICE_RUB, has: hasSeparateVideoShot }
];
const EXTRAS = RELEASE_EXTRAS;

export function calculateReleasePrice(tracks: ReleasePricingTrack[]): ReleasePrice {
  const lines: ReleasePriceLine[] = [
    { kind: "base", label: "Релиз", unitRub: RELEASE_BASE_PRICE_RUB, count: 1, amountRub: RELEASE_BASE_PRICE_RUB }
  ];
  for (const extra of EXTRAS) {
    const count = tracks.filter(extra.has).length;
    if (count > 0) {
      lines.push({ kind: extra.kind, label: extra.label, unitRub: extra.unitRub, count, amountRub: count * extra.unitRub });
    }
  }
  return { lines, totalRub: lines.reduce((sum, line) => sum + line.amountRub, 0) };
}

export const RELEASE_PRICING_TRACK_SELECT = {
  text: true,
  text_sync: true,
  video: true,
  video_shot: true
} as const;

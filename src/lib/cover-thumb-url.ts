/**
 * Small copies of release covers for lists. Originals weigh up to 20 MB, a list tile needs ~20 KB.
 * Pure code: shared by the browser components and the /api/uploads/thumb route.
 */
export const COVER_THUMB_WIDTHS = [256, 640] as const;
export type CoverThumbWidth = (typeof COVER_THUMB_WIDTHS)[number];

const OBJECT_ROUTE = "/api/uploads/object/";
const THUMB_ROUTE = "/api/uploads/thumb/";

/** Only public cover folders have small copies; everything else keeps its own address. */
export function isCoverThumbKey(key: string): boolean {
  return /^(?:previews|covers)\/.+\.(?:jpe?g|png|webp)$/iu.test(key);
}

export function parseCoverThumbWidth(value: string | null | undefined): CoverThumbWidth | null {
  if (!value) return COVER_THUMB_WIDTHS[0];
  return COVER_THUMB_WIDTHS.find((width) => String(width) === value) ?? null;
}

/** The small copy's address, or the same address when there is no small copy for it. */
export function coverThumbUrl(src: string, width: CoverThumbWidth = 256): string {
  if (!src.startsWith(OBJECT_ROUTE) || /[?#]/u.test(src)) return src;
  const key = src.slice(OBJECT_ROUTE.length);
  return isCoverThumbKey(key) ? `${THUMB_ROUTE}${key}?w=${width}` : src;
}

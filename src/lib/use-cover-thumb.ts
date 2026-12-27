"use client";

import { coverThumbUrl, type CoverThumbWidth } from "@/lib/cover-thumb-url";
import { useBrokenCover } from "@/lib/use-broken-cover";

/**
 * Cover for a list: the small copy first, the original if the copy does not load,
 * and `src: null` (the caller's placeholder) if neither does.
 */
export function useCoverThumb(src: string | null | undefined, width: CoverThumbWidth = 256): {
  src: string | null;
  onError: () => void;
  ref: (img: HTMLImageElement | null) => void;
} {
  const small = src ? coverThumbUrl(src, width) : null;
  const copy = useBrokenCover(small);
  const original = useBrokenCover(src);
  if (small && small !== src && !copy.broken) return { src: small, onError: copy.onError, ref: copy.ref };
  return { src: src && !original.broken ? src : null, onError: original.onError, ref: original.ref };
}

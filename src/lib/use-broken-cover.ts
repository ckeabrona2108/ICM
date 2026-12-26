"use client";

import * as React from "react";

/**
 * Remembers which cover address did not load, so a new address is tried again on its own.
 * Give `ref` to the <img> too: a picture that failed before the page woke up never fires onError.
 */
export function useBrokenCover(src: string | null | undefined): {
  broken: boolean;
  onError: () => void;
  ref: (img: HTMLImageElement | null) => void;
} {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const onError = React.useCallback(() => setFailedSrc(src ?? null), [src]);
  const ref = React.useCallback(
    (img: HTMLImageElement | null) => {
      if (img && img.complete && img.naturalWidth === 0) setFailedSrc(src ?? null);
    },
    [src]
  );
  return { broken: Boolean(src) && failedSrc === src, onError, ref };
}

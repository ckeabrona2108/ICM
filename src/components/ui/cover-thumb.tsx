"use client";

import { Music2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { useCoverThumb } from "@/lib/use-cover-thumb";

/**
 * Release cover for lists: loads a small copy, not the full-size original. A missing or broken
 * file shows one calm placeholder (flat tile + note), never the browser's broken-image icon or alt text.
 */
export function CoverThumb({ src, className }: { src?: string | null; className?: string }) {
  const cover = useCoverThumb(src);
  return (
    <span className={cn("relative grid shrink-0 place-items-center overflow-hidden bg-[#1f1f20] text-white/35", className)}>
      {cover.src ? (
        // eslint-disable-next-line @next/next/no-img-element -- covers come from the artist's own storage
        <img src={cover.src} alt="" loading="lazy" decoding="async" ref={cover.ref} onError={cover.onError} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <Music2 className="h-[38%] w-[38%] max-h-6 max-w-6" />
      )}
    </span>
  );
}

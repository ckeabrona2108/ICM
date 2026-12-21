"use client";

import * as React from "react";
import { Music2 } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Release cover for lists. A missing or broken file shows one calm placeholder
 * (soft violet gradient + note), never the browser's broken-image icon or alt text.
 */
export function CoverThumb({ src, className }: { src?: string | null; className?: string }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [src]);
  return (
    <span className={cn("relative grid shrink-0 place-items-center overflow-hidden bg-[linear-gradient(135deg,#2a2440,#15141d)] text-white/35", className)}>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- covers come from the artist's own storage
        <img src={src} alt="" onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <Music2 className="h-[38%] w-[38%] max-h-6 max-w-6" />
      )}
    </span>
  );
}

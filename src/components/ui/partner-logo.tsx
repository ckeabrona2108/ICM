"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/** Logo of a partner. A missing or broken file gives the first letter of the brand, never a torn picture. */
export function PartnerLogo({ src, name, accent, className }: { src?: string | null; name: string; accent?: string; className?: string }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return (
      <span aria-hidden className={cn("grid shrink-0 place-items-center font-semibold text-white", className)} style={{ background: accent ?? "var(--ux-accent)" }}>
        {name.trim().slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- partner logos live on any https host
    <img
      ref={(img) => {
        // A logo that failed before hydration never fires onError: check it once mounted.
        if (img && img.complete && img.naturalWidth === 0) setFailed(true);
      }}
      src={src}
      alt=""
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

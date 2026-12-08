"use client";

import { Disc3 } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";

/** A release cover that falls back to a tinted disc when there is none or it fails to load. */
export function PartnerCoverImage({ url, className }: { url: string | null; className?: string }) {
  const [failed, setFailed] = React.useState(false);
  const imageRef = React.useRef<HTMLImageElement>(null);

  // A server-rendered image can fail before hydration attaches onError: check it once mounted.
  React.useEffect(() => {
    const image = imageRef.current;
    if (image?.complete && image.naturalWidth === 0) setFailed(true);
  }, [url]);

  if (!url || failed) {
    return (
      <span
        className={cn(className, "grid shrink-0 place-items-center text-[var(--ux-accent)]")}
        style={{ background: "color-mix(in srgb, var(--ux-accent) 14%, transparent)" }}
      >
        <Disc3 className="h-5 w-5" />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- covers come from our storage or store CDNs
  return <img ref={imageRef} src={url} alt="" onError={() => setFailed(true)} className={cn(className, "shrink-0 object-cover")} />;
}

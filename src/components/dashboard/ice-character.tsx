"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Айси, the assistant's own character: a melting scoop that blinks, thinks and is glad to answer.
 * Motion lives in globals.css (.ice-*) and stops for people who asked for less of it.
 */
export function IceCharacter({
  mood = "calm",
  followPointer = false,
  className
}: {
  mood?: "calm" | "think" | "happy";
  followPointer?: boolean;
  className?: string;
}) {
  const id = React.useId();
  const root = React.useRef<HTMLSpanElement | null>(null);
  const eyes = React.useRef<SVGGElement | null>(null);

  React.useEffect(() => {
    if (!followPointer) return;
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !root.current || !eyes.current) return;
      const box = root.current.getBoundingClientRect();
      const x = event.clientX - box.left - box.width / 2;
      const y = event.clientY - box.top - box.height / 2;
      const length = Math.hypot(x, y) || 1;
      const shift = Math.min(6, length / 40);
      eyes.current.style.transform = `translate(${(x / length) * shift}px, ${(y / length) * shift}px)`;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [followPointer]);

  return (
    <span ref={root} data-mood={mood} aria-hidden className={cn("ice block shrink-0", className)}>
      <svg viewBox="0 0 100 100" className="block h-full w-full overflow-visible">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0.7" y2="1">
            <stop stopColor="#b9adff" />
            <stop offset="1" stopColor="#6b50f5" />
          </linearGradient>
        </defs>
        <g className="ice-body">
          <rect className="ice-drip" x="66" y="66" width="11" height="20" rx="5.5" fill="#6f55f7" />
          <path
            d="M50 8C27 8 11 26 11 48c0 8 1 14 3 19 2 6 10 6 13 1 3 7 12 8 16 1 3 8 14 8 17 0 4 6 12 6 15 0 4 4 11 3 12-3 2-5 2-11 2-18C89 26 73 8 50 8Z"
            fill={`url(#${id})`}
          />
          <path d="M27 27c5-7 12-10 19-11" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="5" strokeLinecap="round" />
          <g ref={eyes} className="ice-eyes">
            {mood === "happy" ? (
              <path d="M31 49q7-11 14 0M55 49q7-11 14 0" fill="none" stroke="#15121f" strokeWidth="5" strokeLinecap="round" />
            ) : (
              <>
                <rect className="ice-eye" x="33" y="37" width="10" height="17" rx="5" fill="#15121f" />
                <rect className="ice-eye" x="57" y="37" width="10" height="17" rx="5" fill="#15121f" />
              </>
            )}
          </g>
        </g>
      </svg>
    </span>
  );
}

"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";

/** Copies to every other track at once; the tick is the only confirmation. */
export function TrackCopyButton({
  label,
  description,
  disabled,
  onCopy
}: {
  label: string;
  /** Full name for screen readers when the label alone is not enough. */
  description?: string;
  disabled?: boolean;
  onCopy: () => void;
}) {
  const [done, setDone] = React.useState(false);
  const timer = React.useRef<number>();
  React.useEffect(() => () => window.clearTimeout(timer.current), []);
  const Icon = done ? Check : Copy;

  return (
    <button
      type="button"
      disabled={disabled}
      title="Скопировать во все треки релиза"
      aria-label={description}
      onClick={() => {
        onCopy();
        setDone(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setDone(false), 1600);
      }}
      className={`inline-flex min-h-9 items-center gap-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:text-white/25 ${
        done ? "text-emerald-300" : "text-white/65 hover:text-white"
      }`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {done && label === "Скопировать" ? "Скопировано" : label}
      <span role="status" className="sr-only">{done ? "Скопировано" : ""}</span>
    </button>
  );
}

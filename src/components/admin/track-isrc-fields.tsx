"use client";

import * as React from "react";
import { ClipboardPaste } from "lucide-react";

import { cn } from "@/lib/utils";
import { isValidIsrc, normalizeIsrc, parseIsrcPaste } from "@/lib/track-isrc";

export type TrackIsrcFieldTrack = { id: string; title: string; subtitle?: string };

/** Track id → typed ISRC; starts from the codes the tracks already have. */
export function initialTrackIsrcs(tracks: Array<TrackIsrcFieldTrack & { isrc?: string | null }>): Record<string, string> {
  return Object.fromEntries(
    tracks.map((track) => {
      const value = normalizeIsrc(track.isrc && track.isrc !== "-" ? track.isrc : "");
      return [track.id, isValidIsrc(value) ? value : ""];
    })
  );
}

export function findInvalidTrackIsrc(tracks: TrackIsrcFieldTrack[], values: Record<string, string>): string | null {
  for (const track of tracks) {
    const value = (values[track.id] ?? "").trim();
    if (value && !isValidIsrc(value)) return `ISRC трека «${track.title}» записан неверно: нужно 12 знаков, например RUAGT2332748.`;
  }
  return null;
}

/** Loads a release's tracks for the ISRC fields (the releases list does not carry tracks). */
export function useReleaseTrackIsrcs(releaseId: string | null) {
  const [tracks, setTracks] = React.useState<TrackIsrcFieldTrack[] | null>(null);
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setTracks(null);
    setValues({});
    setError(null);
    if (!releaseId) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/admin/releases/${releaseId}/isrc`);
        const payload = (await response.json().catch(() => null)) as
          | { tracks?: Array<TrackIsrcFieldTrack & { isrc?: string }>; error?: string }
          | null;
        if (!response.ok || !payload?.tracks) throw new Error(payload?.error ?? "Не удалось загрузить треки.");
        if (cancelled) return;
        setTracks(payload.tracks);
        setValues(initialTrackIsrcs(payload.tracks));
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Не удалось загрузить треки.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [releaseId]);

  return { tracks, values, setValues, error };
}

/**
 * One ISRC field per track, plus «Вставить столбцом»: a column of codes copied from Zvonko or Excel
 * is spread over the tracks in their order, so a 12-track album takes one paste.
 */
export function TrackIsrcFields({
  tracks,
  values,
  onChange,
  compact
}: {
  tracks: TrackIsrcFieldTrack[];
  values: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  compact?: boolean;
}) {
  const [pasteOpen, setPasteOpen] = React.useState(false);
  const [pasteText, setPasteText] = React.useState("");
  const [pasteNote, setPasteNote] = React.useState<string | null>(null);

  if (tracks.length === 0) return <p className="text-[13px] text-white/50">В релизе нет треков.</p>;

  const applyPaste = () => {
    const codes = parseIsrcPaste(pasteText);
    if (codes.length === 0) {
      setPasteNote("Не нашли ни одного ISRC в тексте.");
      return;
    }
    const next = { ...values };
    tracks.forEach((track, index) => {
      if (codes[index]) next[track.id] = codes[index];
    });
    onChange(next);
    setPasteNote(
      codes.length === tracks.length
        ? null
        : `Кодов ${codes.length}, треков ${tracks.length}: разложили по порядку, проверьте.`
    );
    setPasteText("");
    setPasteOpen(false);
  };

  return (
    <div>
      <div className={cn("space-y-2", !compact && "max-h-[320px] overflow-y-auto pr-1")}>
        {tracks.map((track, index) => {
          const value = values[track.id] ?? "";
          const invalid = value.trim() !== "" && !isValidIsrc(value);
          return (
            <div key={track.id} className="flex items-center gap-3">
              <span className="w-6 shrink-0 text-right text-[12px] tabular-nums text-white/40">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate text-[13px] text-white/80" title={track.title}>
                {track.title}
                {track.subtitle ? <span className="text-white/45"> · {track.subtitle}</span> : null}
              </span>
              <input
                value={value}
                onChange={(event) => onChange({ ...values, [track.id]: event.target.value.toUpperCase() })}
                onBlur={() => {
                  const normalized = normalizeIsrc(value);
                  if (normalized !== value && isValidIsrc(normalized)) onChange({ ...values, [track.id]: normalized });
                }}
                spellCheck={false}
                placeholder="RUAGT2332748"
                className={cn(
                  "h-9 w-[150px] shrink-0 rounded-lg border bg-black/25 px-2.5 font-mono text-[13px] text-white outline-none",
                  invalid ? "border-rose-400/60" : "border-white/[0.12] focus:border-[#7b3df5]/60"
                )}
              />
            </div>
          );
        })}
      </div>
      {tracks.length > 1 ? (
        pasteOpen ? (
          <div className="mt-3">
            <textarea
              value={pasteText}
              onChange={(event) => setPasteText(event.target.value)}
              rows={4}
              autoFocus
              placeholder={"RUAGT2407467\nRUAGT2407468\n…"}
              className="w-full resize-none rounded-xl border border-white/[0.12] bg-black/25 px-3 py-2 font-mono text-[13px] text-white outline-none focus:border-[#7b3df5]/60"
            />
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={applyPaste}
                className="h-9 rounded-lg bg-[#7b3df5] px-3 text-[13px] font-semibold text-white hover:bg-[#8a52ff]"
              >
                Разложить по трекам
              </button>
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="h-9 rounded-lg border border-white/[0.12] px-3 text-[13px] text-white/70 hover:text-white"
              >
                Отмена
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setPasteOpen(true);
              setPasteNote(null);
            }}
            className="mt-3 flex items-center gap-1.5 text-[13px] font-medium text-[#b79bff] hover:text-white"
          >
            <ClipboardPaste className="h-3.5 w-3.5" /> Вставить столбцом
          </button>
        )
      ) : null}
      {pasteNote ? <p className="mt-2 text-[12px] text-amber-200">{pasteNote}</p> : null}
    </div>
  );
}

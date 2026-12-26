"use client";

import { ChevronDown } from "lucide-react";
import * as React from "react";

import { PlatformIcon } from "@/components/analytics/analytics-ui";
import { ReleaseCover } from "@/components/releases/release-covers";
import { formatRubCurrency } from "@/lib/currency-format";
import { breakdownByTracks, linesByPeriod, tracksWord, type BreakdownLine } from "@/lib/report-track-breakdown";
import { cn } from "@/lib/utils";

const number = (value: number) => value.toLocaleString("ru-RU");

function Figures({ count, amount, strong }: { count: number; amount: number; strong?: boolean }) {
  return (
    <span className="ml-auto flex shrink-0 flex-col items-end sm:flex-row sm:items-center">
      <span className="order-2 text-[12px] tabular-nums text-white/60 sm:order-1 sm:w-24 sm:text-right sm:text-[13px]">
        <span className="sm:hidden">Кол-во: </span>
        {count ? number(count) : "—"}
      </span>
      <span className={cn("order-1 whitespace-nowrap text-[13px] tabular-nums sm:order-2 sm:w-32 sm:text-right", strong ? "font-semibold text-white" : "text-white/80")}>
        {formatRubCurrency(amount)}
      </span>
    </span>
  );
}

const Chevron = ({ open }: { open: boolean }) => (
  <ChevronDown className={cn("h-4 w-4 shrink-0 text-white/50 transition-transform duration-200 ease-out motion-reduce:transition-none", open && "rotate-180")} />
);

/** Where and when one track was played: the platforms under each month. */
function TrackLines({ lines }: { lines: BreakdownLine[] }) {
  return (
    <div className="space-y-4 px-3.5 pb-4 pt-3 sm:pl-[70px] sm:pr-[42px]">
      {linesByPeriod(lines).map((period) => (
        <div key={period.period}>
          <div className="flex items-center gap-3 border-b border-white/[0.08] pb-1.5 text-[12px] font-semibold text-white/60">
            <span>{period.period}</span>
            <Figures count={period.count} amount={period.amount} />
          </div>
          {period.lines.map((line) => (
            <div key={line.key} className="flex items-center gap-2.5 border-b border-white/[0.04] py-2 last:border-b-0">
              <PlatformIcon platform={line.platform ?? ""} size={26} />
              <span className="min-w-0 text-[13px] sm:flex sm:items-baseline sm:gap-2">
                <span className="block break-words text-white/85">{line.platform ?? "Площадка не указана"}</span>
                {line.usage ? <span className="block text-[12px] text-white/50">{line.usage}</span> : null}
              </span>
              <Figures count={line.count} amount={line.amount} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function ReportTrackBreakdown({ items }: { items: Parameters<typeof breakdownByTracks>[0] }) {
  const releases = React.useMemo(() => breakdownByTracks(items), [items]);
  const [open, setOpen] = React.useState<Set<string>>(() => new Set(releases.length === 1 ? [releases[0].key] : []));
  const toggle = (key: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <div className="mt-3 divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/[0.07] bg-black/20">
      {releases.map((release) => {
        const opened = open.has(release.key);
        const single = release.tracks.length === 1;
        return (
          <div key={release.key}>
            <button
              type="button"
              aria-expanded={opened}
              onClick={() => toggle(release.key)}
              className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors duration-150 hover:bg-white/[0.03]"
            >
              <ReleaseCover upc={release.upc} title={release.title} track={release.tracks[0].title} className="size-11 shrink-0 rounded-lg" />
              <span className="min-w-0">
                <span className="block break-words text-[14px] font-semibold text-white">{release.title}</span>
                <span className="block break-words text-[12px] text-white/60">
                  {[release.artist, single ? null : tracksWord(release.tracks.length)].filter(Boolean).join(" · ")}
                  {release.upc ? <span className="hidden sm:inline"> · UPC {release.upc}</span> : null}
                </span>
              </span>
              <Figures count={release.count} amount={release.amount} strong />
              <Chevron open={opened} />
            </button>
            {opened && single ? <TrackLines lines={release.tracks[0].lines} /> : null}
            {opened && !single ? (
              <ol className="border-t border-white/[0.05] bg-white/[0.015]">
                {release.tracks.map((track, index) => {
                  const key = `${release.key}/${track.key}`;
                  const trackOpen = open.has(key);
                  return (
                    <li key={key} className="border-b border-white/[0.05] last:border-b-0">
                      <button
                        type="button"
                        aria-expanded={trackOpen}
                        onClick={() => toggle(key)}
                        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors duration-150 hover:bg-white/[0.03]"
                      >
                        <span className="w-5 shrink-0 text-center text-[12px] tabular-nums text-white/50 sm:w-11">{index + 1}</span>
                        <span className="min-w-0">
                          <span className="block break-words text-[13px] font-semibold text-white/90">{track.title}</span>
                          {track.isrc ? <span className="block text-[12px] text-white/50">ISRC {track.isrc}</span> : null}
                        </span>
                        <Figures count={track.count} amount={track.amount} strong />
                        <Chevron open={trackOpen} />
                      </button>
                      {trackOpen ? <TrackLines lines={track.lines} /> : null}
                    </li>
                  );
                })}
              </ol>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

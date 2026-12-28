"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRightLeft, ChevronDown, ChevronRight } from "lucide-react";

import { CoverThumb } from "@/components/ui/cover-thumb";
import type { TransferringRelease } from "@/lib/catalog-transfer-shared";
import { readableDate } from "@/lib/readable-date";
import { plural } from "@/lib/release-delivery";
import { cn } from "@/lib/utils";

const FIRST_SHOWN = 3;
const requestHref = (release: TransferringRelease) => `/dashboard/catalog-transfer#${release.requestId}`;

/**
 * Releases on their way from another distributor: grey, with nothing to edit, until the real ones
 * appear in the list. Their covers come from the platforms by UPC.
 */
export function TransferringReleases({ releases, view }: { releases: TransferringRelease[]; view: "list" | "grid" }) {
  const [covers, setCovers] = React.useState<Record<string, string>>({});
  const [all, setAll] = React.useState(false);

  React.useEffect(() => {
    let alive = true;
    fetch("/api/catalog-transfers/covers")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { covers?: Record<string, string> } | null) => {
        if (alive && payload?.covers) setCovers(payload.covers);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const limit = view === "grid" ? 5 : FIRST_SHOWN;
  const shown = all ? releases : releases.slice(0, limit);
  const keyOf = (release: TransferringRelease, index: number) => `${release.requestId}:${release.upc || index}`;

  return (
    <section aria-label="Релизы в процессе переноса" className="mb-6">
      <p className="mb-3 text-[13.5px] text-white/55">
        Переносятся от прежнего дистрибьютора: {releases.length}. Обычно это занимает от 1 до 3 месяцев.
      </p>
      {view === "grid" ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {shown.map((release, index) => (
            <GridCard key={keyOf(release, index)} release={release} cover={covers[release.upc]} />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {shown.map((release, index) => (
            <RowCard key={keyOf(release, index)} release={release} cover={covers[release.upc]} />
          ))}
        </div>
      )}
      {releases.length > limit ? (
        <button
          type="button"
          onClick={() => setAll((value) => !value)}
          aria-expanded={all}
          className="mt-1 inline-flex h-11 items-center text-[13.5px] font-medium text-white/60 underline-offset-4 transition-colors hover:text-white hover:underline"
        >
          {all ? "Свернуть" : `Показать все (${releases.length})`}
        </button>
      ) : null}
    </section>
  );
}

/** A request sent back on its way keeps its cards and says what it waits for. */
const LABEL: Partial<Record<TransferringRelease["status"], string>> = { changes: "Нужны правки", review: "На проверке" };

function Pill({ status, className }: { status: TransferringRelease["status"]; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.05] px-2.5 text-[12px] font-medium text-white/70", className)}>
      <ArrowRightLeft aria-hidden className="h-3 w-3" />
      {LABEL[status] ?? "Переносится"}
    </span>
  );
}

function RowCard({ release, cover }: { release: TransferringRelease; cover?: string }) {
  const [open, setOpen] = React.useState(false);
  const title = release.title.trim() || "Без названия";
  const single = release.tracks.length === 1 ? release.tracks[0] : null;
  return (
    <article className="overflow-hidden rounded-[20px] border border-white/[0.06] bg-white/[0.02]">
      <div className="flex items-center gap-4 p-4">
        <CoverThumb src={cover} className="h-[72px] w-[72px] rounded-[14px] opacity-55 grayscale" />
        <div className="min-w-0 flex-1">
          <Pill status={release.status} />
          <h3 className="mt-1.5 truncate text-[17px] font-semibold leading-tight text-white/75">{title}</h3>
          <p className="mt-0.5 truncate text-[13px] text-white/55">{release.artist}</p>
          <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[12.5px] tabular-nums text-white/55">
            {release.upc ? <span>UPC {release.upc}</span> : null}
            {single?.isrc ? <span>ISRC {single.isrc}</span> : null}
            {release.releaseDate ? <span>Вышел {readableDate(release.releaseDate)}</span> : null}
          </p>
        </div>
        <Link
          href={requestHref(release)}
          aria-label={`Открыть заявку на перенос: ${title}`}
          className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl px-2 text-[13.5px] font-medium text-white/60 transition-colors hover:bg-white/[0.05] hover:text-white sm:px-3"
        >
          <span className="hidden sm:inline">Заявка</span>
          <ChevronRight aria-hidden className="h-4 w-4" />
        </Link>
      </div>
      {release.tracks.length > 1 ? (
        <>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            className="flex w-full items-center justify-between border-t border-white/[0.05] px-4 py-2.5 text-left text-[13px] font-medium text-white/60 transition-colors hover:text-white"
          >
            {release.tracks.length} {plural(release.tracks.length, "трек", "трека", "треков")}
            <ChevronDown aria-hidden className={cn("h-4 w-4 transition-transform duration-200", open && "rotate-180")} />
          </button>
          {open ? (
            <ol className="border-t border-white/[0.05] px-4 py-2">
              {release.tracks.map((track, index) => (
                <li key={`${track.isrc}:${index}`} className="flex items-baseline gap-3 py-1.5 text-[13px] text-white/60">
                  <span className="w-5 shrink-0 tabular-nums text-white/45">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{track.title}</span>
                  <span className="shrink-0 tabular-nums text-white/55">{track.isrc}</span>
                </li>
              ))}
            </ol>
          ) : null}
        </>
      ) : null}
    </article>
  );
}

function GridCard({ release, cover }: { release: TransferringRelease; cover?: string }) {
  return (
    <Link href={requestHref(release)} className="block rounded-2xl border border-white/[0.06] bg-white/[0.02] p-2.5 transition-colors hover:border-white/[0.16]">
      <div className="relative">
        <CoverThumb src={cover} className="aspect-square w-full rounded-xl opacity-55 grayscale" />
        <Pill status={release.status} className="absolute left-2 top-2 border-transparent bg-black/70 text-white/85" />
      </div>
      <div className="px-1 pb-0.5 pt-2.5">
        <p className="truncate text-[14px] font-semibold text-white/75">{release.title.trim() || "Без названия"}</p>
        <p className="truncate text-[12px] text-white/55">{release.artist}</p>
        {release.upc ? <p className="mt-1.5 truncate text-[11px] tabular-nums text-white/55">UPC {release.upc}</p> : null}
      </div>
    </Link>
  );
}

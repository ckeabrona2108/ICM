"use client";

import * as React from "react";
import { Check, ChevronDown, ChevronsUpDown, ChevronUp, SlidersHorizontal } from "lucide-react";

import type { AnalyticsFilterState } from "@/components/analytics/analytics-filters";
import { AnalyticsCard, PlatformIcon, SkeletonBlock, formatCount, formatCountryName } from "@/components/analytics/analytics-ui";
import { ReleaseCover } from "@/components/releases/release-covers";
import type { AnalyticsTableApiResponse, AnalyticsTableRowResponse } from "@/lib/api/contracts";
import {
  ANALYTICS_BREAKDOWNS,
  BREAKDOWN_LABELS,
  breakdownBlockedReason,
  isAudienceBreakdown,
  sanitizeBreakdowns,
  toggleBreakdown,
  type AnalyticsBreakdown
} from "@/lib/analytics-table-columns";
import { cn } from "@/lib/utils";

type InfoColumn = "title" | "artist" | "release" | "upc" | "isrc" | "payStreams" | "streams";
type ColumnKey = InfoColumn | AnalyticsBreakdown;
type View = "release" | "track";

const PAGE = 10;
const STORAGE_KEY = "icm:analytics-table";
const INFO_COLUMNS: InfoColumn[] = ["title", "artist", "release", "upc", "isrc"];
const NUMBER_COLUMNS: InfoColumn[] = ["payStreams", "streams"];
const DEFAULT_INFO: InfoColumn[] = ["title", "artist", "release", "payStreams", "streams"];

const LABELS: Record<InfoColumn, string> = {
  title: "Название",
  artist: "Артист",
  release: "Релиз",
  upc: "UPC",
  isrc: "ISRC",
  payStreams: "Больше 30 секунд",
  streams: "Все прослушивания"
};

const WIDTHS: Record<ColumnKey, number> = {
  title: 240, artist: 140, release: 150, upc: 145, isrc: 145, country: 140, platform: 180, date: 120,
  device: 210, os: 200, age: 120, gender: 120, payStreams: 165, streams: 180
};

const isBreakdown = (key: ColumnKey): key is AnalyticsBreakdown => (ANALYTICS_BREAKDOWNS as readonly string[]).includes(key);
const isNumber = (key: ColumnKey) => key === "payStreams" || key === "streams";
const label = (key: ColumnKey) => (isBreakdown(key) ? BREAKDOWN_LABELS[key] : LABELS[key]);

function formatDay(value: string | null): string {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  return `${day}.${month}.${year}`;
}

function cellText(row: AnalyticsTableRowResponse, key: ColumnKey): string {
  switch (key) {
    case "title": return row.title ?? "—";
    case "artist": return row.artist ?? "—";
    case "release": return row.release_title ?? "—";
    case "upc": return row.upc || "—";
    case "isrc": return row.isrc || "—";
    case "country": return row.country ? formatCountryName(row.country) : "—";
    case "platform": return row.platform || "—";
    case "date": return formatDay(row.date);
    case "payStreams": return formatCount(row.pay_streams);
    case "streams": return formatCount(row.streams);
    default: return row.audience ?? "Нет данных";
  }
}

function sortValue(row: AnalyticsTableRowResponse, key: ColumnKey): string | number {
  if (key === "streams") return row.streams;
  if (key === "payStreams") return row.pay_streams;
  if (key === "date") return row.date ?? "";
  return cellText(row, key);
}

/** The menu behind the settings button: every column of the table with a tick, as on the platforms' own reports. */
function ColumnsMenu({
  view,
  info,
  breakdowns,
  filters,
  onInfo,
  onBreakdown
}: {
  view: View;
  info: InfoColumn[];
  breakdowns: AnalyticsBreakdown[];
  filters: { platform: boolean; country: boolean };
  onInfo: (key: InfoColumn) => void;
  onBreakdown: (key: AnalyticsBreakdown) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    menuRef.current?.scrollIntoView({ block: "nearest" });
    const close = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item = (key: ColumnKey, on: boolean, onClick: () => void, blocked: string | null = null) => (
    <button
      key={key}
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      disabled={Boolean(blocked)}
      onClick={onClick}
      className="flex min-h-10 w-full items-center gap-3 px-4 py-2 text-left text-[14px] text-white transition-colors enabled:hover:bg-white/[0.07] disabled:text-white/40"
    >
      <Check aria-hidden className={cn("h-4 w-4 shrink-0", on && !blocked ? "text-[#a593ff]" : "opacity-0")} />
      <span className="flex-1">{label(key)}</span>
      {blocked ? <span className="text-[12px]">{blocked}</span> : null}
    </button>
  );

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] px-3.5 text-[14px] font-medium text-white transition-[background-color,transform] duration-150 hover:bg-white/[0.06] active:scale-[0.97]"
      >
        <SlidersHorizontal aria-hidden className="h-4 w-4" /> Колонки
      </button>
      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Колонки таблицы"
          className="absolute right-0 top-12 z-[60] scroll-mb-24 max-h-[min(560px,70vh)] w-[300px] max-w-[calc(100vw-48px)] origin-top-right overflow-y-auto rounded-xl border border-white/[0.12] bg-[#1f1f20] py-2 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)] duration-150 animate-in fade-in-0 zoom-in-95"
        >
          <p className="px-4 pb-2 pt-1.5 text-[13px] font-semibold text-white">Колонки таблицы</p>
          {INFO_COLUMNS.filter((key) => view === "track" || (key !== "release" && key !== "isrc")).map((key) => item(key, info.includes(key), () => onInfo(key)))}
          {ANALYTICS_BREAKDOWNS.map((key) => item(key, breakdowns.includes(key), () => onBreakdown(key), breakdownBlockedReason(view, key, filters)))}
          {NUMBER_COLUMNS.map((key) => item(key, info.includes(key), () => onInfo(key)))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * All plays in one table: releases or tracks, split by the columns the artist switches on.
 * On a phone the extra columns move under the name, so nothing scrolls sideways.
 */
export function AnalyticsTableCard({
  filters,
  onSelectRelease
}: {
  filters: AnalyticsFilterState;
  onSelectRelease: (releaseId: string) => void;
}) {
  const [view, setView] = React.useState<View>("release");
  const [info, setInfo] = React.useState<InfoColumn[]>(DEFAULT_INFO);
  const [picked, setPicked] = React.useState<AnalyticsBreakdown[]>([]);
  const [ready, setReady] = React.useState(false);
  const [data, setData] = React.useState<AnalyticsTableApiResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [failed, setFailed] = React.useState(false);
  const [sort, setSort] = React.useState<{ key: ColumnKey; desc: boolean }>({ key: "streams", desc: true });
  const [shown, setShown] = React.useState(PAGE);

  React.useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as { view?: View; info?: InfoColumn[]; picked?: string[] } | null;
      if (saved?.view === "track") setView("track");
      if (Array.isArray(saved?.info)) setInfo([...INFO_COLUMNS, ...NUMBER_COLUMNS].filter((key) => saved.info?.includes(key)));
      if (Array.isArray(saved?.picked)) setPicked(sanitizeBreakdowns("release", saved.picked, { platform: false, country: false }));
    } catch {
      // A blocked or broken storage only means the default columns.
    }
    setReady(true);
  }, []);

  const withTitle = info.includes("title");
  const blockedBy = { platform: Boolean(filters.platform), country: Boolean(filters.country.trim()) };
  const breakdowns = sanitizeBreakdowns(view, picked, blockedBy);
  const content = withTitle ? view : "total";
  const query = new URLSearchParams({ by: content, cols: breakdowns.join(","), days: String(filters.days) });
  if (filters.releaseId) query.set("release_id", filters.releaseId);
  if (filters.platform) query.set("platform", filters.platform);
  if (filters.country.trim()) query.set("country", filters.country.trim());
  if (filters.upc.trim()) query.set("upc", filters.upc.trim());
  const url = `/api/analytics/table?${query.toString()}`;

  React.useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ view, info, picked }));
    } catch {
      // Not saved: the choice lives until the page is closed.
    }
  }, [info, picked, ready, view]);

  React.useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    // Short pause: the country and UPC fields change on every key.
    const timer = window.setTimeout(() => {
      fetch(url, { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error("table");
          setData((await response.json()) as AnalyticsTableApiResponse);
          setShown(PAGE);
          setLoading(false);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setFailed(true);
          setLoading(false);
        });
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [ready, url]);

  function toggleInfo(key: InfoColumn) {
    const next = info.includes(key) ? info.filter((item) => item !== key) : [...INFO_COLUMNS, ...NUMBER_COLUMNS].filter((item) => item === key || info.includes(item));
    // The table always keeps something to count and something to count it by.
    if (!next.includes("streams") && !next.includes("payStreams")) return;
    if (!next.includes("title") && breakdowns.length === 0) setPicked(["country"]);
    setInfo(next);
  }

  function toggleSplit(key: AnalyticsBreakdown) {
    const next = toggleBreakdown(breakdowns, key);
    if (!withTitle && next.length === 0) setInfo((value) => ["title", ...value]);
    setPicked(next);
  }

  const columns: ColumnKey[] = [
    ...INFO_COLUMNS.filter((key) => info.includes(key) && (withTitle || key === "title") && (view === "track" || (key !== "release" && key !== "isrc"))),
    ...breakdowns,
    ...NUMBER_COLUMNS.filter((key) => info.includes(key))
  ];
  const sortKey = columns.includes(sort.key) ? sort.key : columns.includes("streams") ? "streams" : "payStreams";
  const desc = sortKey === sort.key ? sort.desc : true;
  const rows = React.useMemo(() => {
    const direction = desc ? -1 : 1;
    return [...(data?.rows ?? [])].sort((a, b) => {
      const left = sortValue(a, sortKey);
      const right = sortValue(b, sortKey);
      const order = typeof left === "string" ? left.localeCompare(String(right), "ru", { numeric: true }) : left - Number(right);
      return order * direction || b.streams - a.streams;
    });
  }, [data, desc, sortKey]);

  const lead = columns[0];
  const middle = columns.slice(1).filter((key) => !isNumber(key));
  const numbers = columns.filter(isNumber);
  const minWidth = columns.reduce((sum, key) => sum + WIDTHS[key], 0);

  const heading = (key: ColumnKey) => {
    const on = sortKey === key;
    const Icon = !on ? ChevronsUpDown : desc ? ChevronDown : ChevronUp;
    return (
      <th
        key={key}
        scope="col"
        aria-sort={on ? (desc ? "descending" : "ascending") : "none"}
        style={{ "--w": `${WIDTHS[key]}px` } as React.CSSProperties}
        className={cn(
          "p-0 font-medium md:w-[var(--w)]",
          key === lead ? "pl-4 sm:pl-5" : "pr-4",
          isNumber(key) && "w-[86px] text-right max-md:pr-2 last:pr-4 sm:last:pr-5",
          !isNumber(key) && key !== lead && "max-md:hidden"
        )}
      >
        <button
          type="button"
          onClick={() => setSort({ key, desc: on ? !desc : isNumber(key) || key === "date" })}
          className={cn(
            "inline-flex items-center gap-1.5 whitespace-nowrap py-3 text-[12px] transition-colors hover:text-white sm:text-[13px]",
            on ? "text-white" : "text-white/65"
          )}
        >
          {isNumber(key) ? <><span className="md:hidden">{key === "streams" ? "Все" : "30+ сек"}</span><span className="max-md:hidden">{label(key)}</span></> : label(key)}
          <Icon aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-70" />
        </button>
      </th>
    );
  };

  const cell = (row: AnalyticsTableRowResponse, key: ColumnKey) =>
    key === "platform" && row.platform ? (
      <span className="flex min-w-0 items-center gap-2"><PlatformIcon platform={row.platform} /><span className="truncate">{row.platform}</span></span>
    ) : (
      cellText(row, key)
    );

  return (
    <AnalyticsCard
      title={withTitle ? (view === "track" ? "Треки" : "Релизы") : "Все прослушивания"}
      hint={
        <span className="flex flex-wrap items-center gap-2">
          <span className="inline-flex rounded-xl bg-white/[0.05] p-1" role="group" aria-label="Что показать в таблице">
            {([["release", "Релизы"], ["track", "Треки"]] as const).map(([key, text]) => (
              <button
                key={key}
                type="button"
                aria-pressed={withTitle && view === key}
                onClick={() => {
                  setView(key);
                  if (!withTitle) setInfo((value) => ["title", ...value]);
                }}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
                  withTitle && view === key ? "bg-white/[0.12] text-white" : "text-white/65 hover:text-white"
                )}
              >
                {text}
              </button>
            ))}
          </span>
          <ColumnsMenu view={view} info={info} breakdowns={breakdowns} filters={blockedBy} onInfo={toggleInfo} onBreakdown={toggleSplit} />
        </span>
      }
    >
      {failed ? (
        <p className="text-[14px] font-medium text-rose-300">Не удалось загрузить таблицу. Обновите страницу.</p>
      ) : !data ? (
        <div className="space-y-2">
          <SkeletonBlock className="h-12 w-full" />
          <SkeletonBlock className="h-12 w-full" />
          <SkeletonBlock className="h-12 w-full" />
        </div>
      ) : rows.length === 0 ? (
        <p className="text-[14px] text-white/55">За этот период прослушиваний нет.</p>
      ) : (
        <div aria-busy={loading} className={cn("-mx-4 transition-opacity duration-150 sm:-mx-5", loading && "opacity-50")}>
          <div className="md:overflow-x-auto">
            <table className="w-full table-fixed border-collapse text-left md:min-w-[var(--table)]" style={{ "--table": `${minWidth}px` } as React.CSSProperties}>
              <thead>
                <tr>{columns.map(heading)}</tr>
              </thead>
              <tbody>
                {rows.slice(0, shown).map((row) => {
                  const active = Boolean(row.release_id) && filters.releaseId === row.release_id;
                  const code = view === "track" ? (row.isrc ? `ISRC ${row.isrc}` : null) : row.upc ? `UPC ${row.upc}` : null;
                  const codeShown = columns.includes(view === "track" ? "isrc" : "upc");
                  return (
                    <tr key={row.key} className={cn("border-t border-white/[0.08] text-[14px] text-white transition-colors hover:bg-white/[0.03]", active && "bg-white/[0.05]")}>
                      <td className="py-3 pl-4 pr-3 sm:pl-5 sm:pr-5">
                        <div className="flex items-center gap-3 sm:gap-4">
                          {withTitle ? <ReleaseCover id={row.release_id ?? undefined} upc={row.upc} title={row.release_title ?? ""} className="size-11 shrink-0 rounded-lg" /> : null}
                          <div className="min-w-0">
                            {withTitle && row.release_id ? (
                              <button
                                type="button"
                                aria-pressed={active}
                                title="Показать аналитику этого релиза"
                                onClick={() => onSelectRelease(row.release_id as string)}
                                className="block max-w-full truncate text-left font-medium hover:underline hover:underline-offset-4"
                              >
                                {row.title}
                              </button>
                            ) : (
                              <div className="truncate font-medium">{cell(row, lead)}</div>
                            )}
                            {breakdowns.length > 0 && withTitle ? (
                              <p className="text-[12.5px] leading-[17px] text-white/80 md:hidden">{breakdowns.map((key) => cellText(row, key)).join(" · ")}</p>
                            ) : null}
                            {middle.some((key) => !isBreakdown(key)) ? (
                              <p className="truncate text-[12px] leading-[17px] text-white/55 md:hidden">
                                {/* The code tells releases apart better than the artist's own name repeated on every row. */}
                                {(columns.includes("isrc") && row.isrc) || (columns.includes("upc") && row.upc) || [row.artist, view === "track" && row.release_title !== row.title ? row.release_title : null].filter(Boolean).join(" · ")}
                              </p>
                            ) : null}
                            {!withTitle && middle.length > 0 ? (
                              <p className="text-[12.5px] leading-[17px] text-white/60 md:hidden">{middle.map((key) => cellText(row, key)).join(" · ")}</p>
                            ) : null}
                            {withTitle && code && !codeShown ? <p className="truncate text-[12px] text-white/50 max-md:hidden">{code}</p> : null}
                          </div>
                        </div>
                      </td>
                      {middle.map((key) => (
                        <td key={key} title={cellText(row, key)} className="truncate py-3 pr-4 tabular-nums text-white/85 max-md:hidden">
                          {cell(row, key)}
                        </td>
                      ))}
                      {numbers.map((key) => (
                        <td key={key} className={cn("py-3 pr-2 text-right tabular-nums last:pr-4 md:pr-4 sm:last:pr-5", key === "streams" && "font-semibold")}>
                          {cellText(row, key)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-4 text-[13px] text-white/60 sm:px-5">
            <span>
              Показано {formatCount(Math.min(shown, rows.length))} из {formatCount(data.total_rows)}
            </span>
            {shown < rows.length ? (
              <button type="button" onClick={() => setShown((value) => value + 30)} className="font-semibold text-[#b79bff] hover:text-white">
                Показать ещё
              </button>
            ) : data.total_rows > rows.length ? (
              <span>Дальше самые маленькие строки: сузьте период или выберите релиз</span>
            ) : null}
          </div>
          {breakdowns.some(isAudienceBreakdown) && rows.some((row) => row.audience === null) ? (
            <p className="px-4 pt-2 text-[13px] text-white/60 sm:px-5">«Нет данных» значит, что площадки не прислали эту разбивку по релизу.</p>
          ) : null}
        </div>
      )}
    </AnalyticsCard>
  );
}

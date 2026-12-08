"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Copy, Pencil, Search, SquareArrowOutUpRight } from "lucide-react";

import { SmartLinkPlatformIcon } from "@/components/smart-link/platform-icon";

export interface SmartLinkTableItem {
  releaseId: string;
  title: string;
  artist: string;
  slug: string;
  publicUrl: string;
  /** Shown under the title instead of /l/<slug>: a partner's short address. */
  displayPath?: string;
  coverUrl: string | null;
  /** "YYYY-MM-DD" */
  releaseDate: string;
  livePlatformCodes: string[];
  views: number;
  clicks: number;
}

type Filter = "all" | "live" | "empty";

function pluralizePlatforms(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "площадка";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "площадки";
  return "площадок";
}

function formatDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : value;
}

const ACTION_CLASS =
  "group/action relative grid h-11 w-11 place-items-center rounded-xl text-zinc-300 transition hover:bg-zinc-800 hover:text-white focus-visible:bg-zinc-800 focus-visible:outline-none";

/**
 * Grey tooltip under an action, the same as the distributor's cabinet. The last action of the row aligns it to
 * its right edge (`end`), so the text does not run past the card.
 */
function ActionTip({ text, align = "center" }: { text: string; align?: "center" | "end" }) {
  const box = align === "end" ? "right-0" : "left-1/2 -translate-x-1/2";
  const arrow = align === "end" ? "right-[17px]" : "left-1/2 -translate-x-1/2";
  return (
    <span
      role="tooltip"
      className={`pointer-events-none absolute top-[calc(100%+8px)] z-20 whitespace-nowrap rounded-lg bg-[#6f6f73] px-3 py-1.5 text-[12.5px] text-white opacity-0 shadow-[0_10px_30px_rgba(0,0,0,0.35)] transition-opacity duration-150 group-hover/action:opacity-100 group-focus-visible/action:opacity-100 ${box}`}
    >
      <span className={`absolute -top-[5px] h-2.5 w-2.5 rotate-45 rounded-[2px] bg-[#6f6f73] ${arrow}`} />
      <span className="relative">{text}</span>
    </span>
  );
}

function CopyAction({ url }: { url: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <button
      type="button"
      aria-label="Копировать ссылку"
      onClick={() => {
        void navigator.clipboard
          .writeText(url)
          .then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
          })
          .catch(() => null);
      }}
      className={ACTION_CLASS}
    >
      {copied ? <Check className="h-5 w-5 text-emerald-300" /> : <Copy className="h-5 w-5" />}
      <ActionTip text={copied ? "Скопировано" : "Копировать ссылку"} />
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-[72px]">
      <div className="text-[12px] text-zinc-500">{label}</div>
      <div className="mt-0.5 text-[20px] font-semibold tabular-nums text-white">{value}</div>
    </div>
  );
}

export function SmartLinksTable({ items }: { items: SmartLinkTableItem[] }) {
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<Filter>("all");

  const liveCount = items.filter((item) => item.livePlatformCodes.length > 0).length;
  const filters: Array<{ key: Filter; label: string; count: number; warn?: boolean }> = [
    { key: "all", label: "Все", count: items.length },
    { key: "live", label: "Опубликованы", count: liveCount },
    { key: "empty", label: "Нет ссылок", count: items.length - liveCount, warn: true }
  ];

  const normalizedQuery = query.trim().toLowerCase();
  const visible = items.filter((item) => {
    if (filter === "live" && item.livePlatformCodes.length === 0) return false;
    if (filter === "empty" && item.livePlatformCodes.length > 0) return false;
    if (!normalizedQuery) return true;
    return [item.title, item.artist, item.slug].some((value) => value.toLowerCase().includes(normalizedQuery));
  });

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-10 w-full items-center gap-2 rounded-[12px] border border-zinc-800 bg-zinc-950 px-3 sm:w-80">
          <Search className="h-4 w-4 text-zinc-500" />
          <span className="sr-only">Поиск по релизам</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по названию или артисту"
            className="min-w-0 flex-1 bg-transparent text-[14px] text-zinc-100 outline-none placeholder:text-zinc-500"
          />
        </label>
        {items.length - liveCount > 0
          ? filters.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={filter === item.key}
                onClick={() => setFilter(item.key)}
                className={`h-9 rounded-lg border px-3 text-[13px] transition ${
                  filter === item.key
                    ? "border-zinc-700 bg-zinc-900 text-white"
                    : `border-transparent ${item.warn && item.count > 0 ? "text-amber-300" : "text-zinc-400"} hover:text-zinc-200`
                }`}
              >
                {item.label} · {item.count}
              </button>
            ))
          : null}
      </div>

      <div className="space-y-3">
        {visible.map((item) => {
          const live = item.livePlatformCodes.length > 0;
          const editHref = `/dashboard/releases/${encodeURIComponent(item.releaseId)}/smart-link`;
          return (
            <article
              key={item.releaseId}
              className="flex flex-col gap-4 rounded-[16px] border border-zinc-800 bg-zinc-950/60 p-4 sm:flex-row sm:items-center sm:gap-5"
            >
              <div className="flex min-w-0 flex-1 gap-4">
                <Link href={editHref} className="h-[104px] w-[104px] shrink-0 overflow-hidden rounded-[12px] bg-zinc-800">
                  {item.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                  ) : null}
                </Link>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] text-zinc-400">{item.artist}</p>
                  <Link href={editHref} className="mt-0.5 block truncate text-[16px] font-medium text-white hover:underline">
                    {item.title}
                  </Link>
                  <p className="mt-1 truncate font-mono text-[12.5px] text-zinc-500">{item.displayPath ?? `/l/${item.slug}`}</p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span className="text-[12.5px] text-zinc-400">{formatDate(item.releaseDate)}</span>
                    {live ? (
                      <span
                        className="flex items-center gap-1"
                        title={`${item.livePlatformCodes.length} ${pluralizePlatforms(item.livePlatformCodes.length)} со ссылкой`}
                      >
                        {item.livePlatformCodes.slice(0, 6).map((code) => (
                          <SmartLinkPlatformIcon key={code} code={code} size={20} />
                        ))}
                        {item.livePlatformCodes.length > 6 ? (
                          <span className="grid h-5 min-w-5 place-items-center rounded-[6px] bg-zinc-800 px-1 text-[11px] font-medium text-zinc-300">
                            +{item.livePlatformCodes.length - 6}
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                        Ссылки на площадки ещё ищем
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-5 sm:justify-end">
                <div className="flex gap-5">
                  <Stat label="Просмотров" value={item.views.toLocaleString("ru-RU")} />
                  <Stat label="Переходов" value={item.clicks.toLocaleString("ru-RU")} />
                </div>
                <div className="flex items-center gap-1">
                  <a href={item.publicUrl} target="_blank" rel="noreferrer" aria-label="Открыть смарт-ссылку" className={ACTION_CLASS}>
                    <SquareArrowOutUpRight className="h-5 w-5" />
                    <ActionTip text="Открыть смарт-ссылку" />
                  </a>
                  <CopyAction url={item.publicUrl} />
                  <Link href={editHref} aria-label="Редактировать" className={ACTION_CLASS}>
                    <Pencil className="h-5 w-5" />
                    <ActionTip text="Редактировать" align="end" />
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
        {visible.length === 0 ? (
          <p className="rounded-[16px] border border-zinc-800 bg-zinc-950/60 px-4 py-10 text-center text-sm text-zinc-500">Ничего не нашлось.</p>
        ) : null}
      </div>
    </section>
  );
}

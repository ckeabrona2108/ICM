"use client";

import * as React from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Search,
  SlidersHorizontal
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { CabinetRelease } from "@/lib/cabinet-types";
import {
  hasInconsistentListState as resolveInconsistentState,
  normalizePagination
} from "@/lib/releases-list-utils";
import { PageHeader } from "@/components/layout/page-header";
import {
  DashboardEmptyState,
  DashboardShell,
  FilterPanel
} from "@/components/layout/dashboard-shell";

import { plural, readReleaseDelivery } from "@/lib/release-delivery";
import { ReleaseGridCard } from "./release-grid-card";
import { ReleaseRowCard } from "./release-row-card";
import { TransferringReleases } from "./transferring-releases";
import type { TransferringRelease } from "@/lib/catalog-transfer-shared";
import { DateField } from "@/components/ui/date-field";

type ReleasesView = "list" | "grid";
// v2: everyone starts on the list again (the grid confused people); a later choice is remembered.
const VIEW_STORAGE_KEY = "icm:releases-view-v2";

type SortKey = "createdAt" | "releaseDate" | "title";
type ListTab = "all" | "upcoming";

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: "createdAt", label: "Дата создания" },
  { value: "releaseDate", label: "Дата релиза" },
  { value: "title", label: "Название" }
];

const PER_PAGE_OPTIONS = [10, 20, 50, 100];

interface ReleasesListShellProps {
  title: string;
  description?: string;
  releases: CabinetRelease[];
  /** Releases with a date ahead, nearest first; given only where the list has the «Предстоящие» tab. */
  upcoming?: CabinetRelease[];
  /** Releases on their way from another distributor, shown grey above the list. */
  transferring?: TransferringRelease[];
  emptyTitle?: string;
  emptyDescription?: string;
  showNumber?: boolean;
  showPay?: boolean;
  variant?: "default" | "compact";
  allowDraftDelete?: boolean;
  /** Buttons at the right of the page's title. */
  actions?: React.ReactNode;
}

export function ReleasesListShell({
  title,
  description,
  releases,
  upcoming,
  transferring,
  emptyTitle = "Релизы не найдены",
  emptyDescription = "Здесь пока пусто. Создайте новый релиз, чтобы он появился в этой ленте.",
  showNumber = false,
  showPay = true,
  variant = "compact",
  allowDraftDelete = false,
  actions
}: ReleasesListShellProps) {
  const [visibleReleases, setVisibleReleases] = React.useState(releases);
  const [tab, setTab] = React.useState<ListTab>("all");
  React.useEffect(() => {
    if (upcoming && new URLSearchParams(window.location.search).get("tab") === "upcoming") setTab("upcoming");
  }, [upcoming]);
  const openTab = (next: ListTab) => {
    setTab(next);
    setPage(1);
    const url = new URL(window.location.href);
    if (next === "upcoming") url.searchParams.set("tab", next);
    else url.searchParams.delete("tab");
    window.history.replaceState(window.history.state, "", url);
  };
  const showUpcoming = tab === "upcoming" && Boolean(upcoming);
  const [query, setQuery] = React.useState("");
  // "?q=Артист" (links from the partner page) opens the list already filtered.
  React.useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get("q")?.trim();
    if (initial) setQuery(initial);
  }, []);
  const [platform, setPlatform] = React.useState("");
  const [startDate, setStartDate] = React.useState("");
  const [createdDate, setCreatedDate] = React.useState("");
  const [sort, setSort] = React.useState<SortKey>("createdAt");
  const [perPage, setPerPage] = React.useState(20);
  const [page, setPage] = React.useState(1);
  const [view, setView] = React.useState<ReleasesView>("list");

  React.useEffect(() => {
    try {
      if (window.localStorage.getItem(VIEW_STORAGE_KEY) === "grid") setView("grid");
    } catch {
      // без localStorage остаёмся на списке
    }
  }, []);

  const changeView = (next: ReleasesView) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // выбор просто не запомнится
    }
  };
  const isDraftSection = title.toLowerCase().includes("чернов");

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = (showUpcoming ? upcoming ?? [] : visibleReleases).slice();
    if (q) {
      list = list.filter((r) => {
        const fields = [
          r.title,
          r.artist,
          r.upc,
          r.isrc,
          r.label,
          r.genre,
          r.status,
          r.paymentLabel,
          !r.paid ? "неоплачено" : ""
        ]
          .filter(Boolean)
          .map((s) => String(s).toLowerCase());
        return fields.some((f) => f.includes(q));
      });
    }
    if (platform) {
      const wanted = new RegExp(platform, "iu");
      list = list.filter((r) => readReleaseDelivery(r.submissionData).platforms.names.some((name) => wanted.test(name)));
    }
    if (startDate) list = list.filter((r) => r.startDate === startDate);
    if (createdDate) list = list.filter((r) => r.createdAt === createdDate);

    if (showUpcoming) return list;
    list.sort((a, b) => {
      if (sort === "title") {
        return (a.title ?? "").localeCompare(b.title ?? "");
      }
      // Older releases have no creation date on record: place them by their release date.
      const ka = (a[sort] as string) || a.releaseDate || "";
      const kb = (b[sort] as string) || b.releaseDate || "";
      return kb.localeCompare(ka);
    });
    return list;
  }, [visibleReleases, upcoming, showUpcoming, query, platform, startDate, createdDate, sort]);

  const shownTransfers = React.useMemo(() => {
    // They have no platforms, start or creation date with us yet: such a filter leaves them out.
    if (!transferring?.length || showUpcoming || platform || startDate || createdDate) return [];
    const q = query.trim().toLowerCase();
    if (!q) return transferring;
    return transferring.filter((release) =>
      [release.title, release.artist, release.upc, ...release.tracks.flatMap((track) => [track.title, track.isrc])].some((field) => field.toLowerCase().includes(q))
    );
  }, [transferring, showUpcoming, platform, startDate, createdDate, query]);

  const total = filtered.length;
  const paging = normalizePagination({ total, page, perPage });
  const totalPages = paging.totalPages;
  const safePage = paging.safePage;
  const safePerPage = paging.safePerPage;
  const pageItems = filtered.slice(paging.start, paging.end);
  const hasInconsistentListState = resolveInconsistentState({
    total,
    visibleItemsCount: pageItems.length
  });
  const renderedCards = React.useMemo(
    () =>
      pageItems.map((r, i) => (
        <React.Fragment key={r.id}>
        {showUpcoming ? <UpcomingDate date={r.startDate || r.releaseDate} previous={i > 0 ? pageItems[i - 1].startDate || pageItems[i - 1].releaseDate : null} /> : null}
        <ReleaseRowCard
          release={r}
          index={i}
          showNumber={showNumber}
          showPay={showPay}
          variant={variant}
          allowDraftDelete={allowDraftDelete}
          onDraftDeleted={
            allowDraftDelete
              ? (releaseId, draftsCount) => {
                  setVisibleReleases((current) => current.filter((item) => item.id !== releaseId));
                  if (typeof draftsCount === "number") {
                    window.dispatchEvent(
                      new CustomEvent("dashboard:drafts-count", {
                        detail: { draftsCount }
                      })
                    );
                  }
                }
              : undefined
          }
          onReleaseRemoved={(releaseId) => {
            setVisibleReleases((current) => current.filter((item) => item.id !== releaseId));
          }}
        />
        </React.Fragment>
      )),
    [allowDraftDelete, pageItems, showNumber, showPay, showUpcoming, variant]
  );

  React.useEffect(() => {
    setVisibleReleases(releases);
  }, [releases]);

  React.useEffect(() => {
    setPage(1);
  }, [query, platform, startDate, createdDate, perPage]);

  const shownTitle = React.useRef(title);
  React.useEffect(() => {
    // Only when another section opens: on the first render this would wipe the "?q=" filter.
    if (shownTitle.current === title) return;
    shownTitle.current = title;
    setQuery("");
    setPlatform("");
    setStartDate("");
    setCreatedDate("");
    setSort("createdAt");
    setPerPage(20);
    setPage(1);
  }, [title]);

  React.useEffect(() => {
    if (!hasInconsistentListState) return;
    if (process.env.NODE_ENV !== "production") {
      // eslint-disable-next-line no-console
      console.warn("[releases-list] inconsistent pagination state", {
        title,
        total,
        pageItems: pageItems.length,
        page,
        perPage
      });
    }
    if (safePerPage !== perPage) setPerPage(20);
    if (safePage !== 1) setPage(1);
  }, [hasInconsistentListState, page, pageItems.length, perPage, safePage, safePerPage, title, total]);

  const resetFilters = () => {
    setQuery("");
    setPlatform("");
    setStartDate("");
    setCreatedDate("");
    setSort("createdAt");
    setPerPage(20);
    setPage(1);
  };

  const filtersActive = Boolean(query || platform || startDate || createdDate);

  return (
    <DashboardShell>
      <PageHeader title={title} description={description} actions={actions} />

      {upcoming ? (
        <div role="tablist" aria-label="Релизы" className="mb-5 flex gap-6 border-b border-white/[0.08]">
          {([["all", "Все релизы", releases.length], ["upcoming", "Предстоящие", upcoming.length]] as const).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => openTab(id)}
              className={cn(
                "-mb-px inline-flex h-11 items-center gap-2 border-b-2 text-[15px] font-medium transition-colors",
                tab === id ? "border-[#7b61ff] text-white" : "border-transparent text-white/60 hover:text-white"
              )}
            >
              {label}
              <span className="text-[13px] tabular-nums text-white/45">{count}</span>
            </button>
          ))}
        </div>
      ) : null}

      {/* filters bar */}
      <FilterPanel>
        {/* One row on wide screens: search takes the free space, the rest stay compact. */}
        <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-[minmax(0,1fr)_200px_180px_180px]">
          <div className="relative sm:col-span-3 xl:col-span-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/50" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск: название, исполнитель, UPC, ISRC, лейбл"
              className="ux-control h-11 w-full rounded-2xl pl-10 pr-3.5 text-[14px] font-medium text-white placeholder:text-white/50 outline-none focus:border-[#7b61ff]/60 focus:bg-white/[0.04]"
            />
          </div>
          <SelectInput
            value={platform}
            onChange={setPlatform}
            options={[
              { value: "", label: "Все площадки" },
              { value: "spotify", label: "Spotify" },
              { value: "apple", label: "Apple Music" },
              { value: "yandex", label: "Яндекс Музыка" },
              { value: "vk", label: "VK Музыка" },
              { value: "youtube", label: "YouTube Music" }
            ]}
            disabled={isDraftSection}
          />
          <DateField value={startDate} onChange={setStartDate} placeholder="Дата старта" />
          <DateField value={createdDate} onChange={setCreatedDate} placeholder="Дата создания" />
        </div>

        {filtersActive ? (
          <div className="mt-3 flex items-center justify-end">
            <button
              type="button"
              onClick={resetFilters}
              className="text-[12px] text-white/55 underline-offset-2 transition-colors hover:text-white hover:underline"
            >
              Сбросить фильтры
            </button>
          </div>
        ) : null}
      </FilterPanel>

      {/* meta + sort */}
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        <h2 className="text-[17px] font-semibold text-white">{showUpcoming ? "Скоро выйдут" : "Ваши релизы"}</h2>

        <div className="ml-auto flex flex-wrap items-center gap-4 text-[14px] font-medium text-white/65">
          <div className="inline-flex rounded-xl border border-white/[0.08] bg-white/[0.03] p-1" role="group" aria-label="Вид списка">
            {(
              [
                { id: "list", label: "Список", icon: <List className="h-3.5 w-3.5" /> },
                { id: "grid", label: "Сетка", icon: <LayoutGrid className="h-3.5 w-3.5" /> }
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => changeView(option.id)}
                aria-pressed={view === option.id}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors",
                  view === option.id ? "bg-white/10 text-white" : "text-white/55 hover:text-white"
                )}
              >
                {option.icon}
                {option.label}
              </button>
            ))}
          </div>
          {showUpcoming ? null : <DropdownButton
            icon={<SlidersHorizontal className="h-3 w-3" />}
            label="Сортировать по"
            value={SORT_OPTIONS.find((s) => s.value === sort)?.label ?? "Дата создания"}
            options={SORT_OPTIONS}
            onSelect={(v) => setSort(v as SortKey)}
          />}
          <DropdownButton
            label="Показывать по"
            value={String(perPage)}
            options={PER_PAGE_OPTIONS.map((n) => ({ value: String(n), label: String(n) }))}
            onSelect={(v) => setPerPage(Number(v))}
          />
        </div>
      </div>

      {shownTransfers.length > 0 ? <TransferringReleases releases={shownTransfers} view={view} /> : null}

      {/* list */}
      {total === 0 && shownTransfers.length > 0 ? null : total === 0 ? (
        <DashboardEmptyState
          title={showUpcoming && !filtersActive ? "Предстоящих релизов нет" : emptyTitle}
          description={showUpcoming && !filtersActive ? "Здесь появятся релизы, у которых дата выхода ещё впереди." : emptyDescription}
        />
      ) : (
        <div className="space-y-4">
          {hasInconsistentListState ? (
            <div className="ux-error rounded-2xl p-4 text-[14px] text-white/85">
              <p className="font-medium">Данные есть, но список не отображается из-за состояния фильтров/страницы.</p>
              <button
                type="button"
                onClick={resetFilters}
                className="ux-control-compact mt-2 rounded-xl px-3 py-1.5 text-[12px] font-semibold text-white/85 transition-colors hover:bg-white/[0.05]"
              >
                Сбросить фильтры
              </button>
            </div>
          ) : view === "grid" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {pageItems.map((release) => (
                <ReleaseGridCard key={release.id} release={release} />
              ))}
            </div>
          ) : (
            renderedCards
          )}
        </div>
      )}

      {/* pagination */}
      {totalPages > 1 ? (
        <div className="mt-6 flex items-center justify-center gap-2">
          <PageBtn disabled={safePage === 1} onClick={() => setPage(safePage - 1)}>
            <ChevronLeft className="h-3.5 w-3.5" />
          </PageBtn>
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
            <PageBtn key={p} active={p === safePage} onClick={() => setPage(p)}>
              {p}
            </PageBtn>
          ))}
          <PageBtn disabled={safePage === totalPages} onClick={() => setPage(safePage + 1)}>
            <ChevronRight className="h-3.5 w-3.5" />
          </PageBtn>
        </div>
      ) : null}
    </DashboardShell>
  );
}

/** The day a release comes out and how soon it is; once per day. */
function UpcomingDate({ date, previous }: { date: string; previous: string | null }) {
  if (date === previous) return null;
  const day = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(day.getTime())) return null;
  const today = new Date(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" }) + "T00:00:00Z");
  const days = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const soon = days <= 0 ? "сегодня" : days === 1 ? "завтра" : `через ${days} ${plural(days, "день", "дня", "дней")}`;
  return (
    <p suppressHydrationWarning className="flex items-baseline gap-2.5 pt-2 text-[17px] font-semibold text-white first:pt-0">
      {day.toLocaleDateString("ru-RU", { day: "numeric", month: "long", weekday: "short", timeZone: "UTC" })}
      <span className="text-[14px] font-normal text-white/55">{soon}</span>
    </p>
  );
}

function SelectInput({
  value,
  onChange,
  options,
  disabled = false
}: {
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
}) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={cn(
          "ux-control h-11 w-full appearance-none rounded-2xl px-3.5 pr-9 text-[14px] font-medium outline-none focus:border-[#7b61ff]/60",
          value ? "text-white" : "text-white/60",
          disabled && "cursor-not-allowed opacity-60"
        )}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-[#151516]">
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/50" />
    </div>
  );
}

function DropdownButton({
  icon,
  label,
  value,
  options,
  onSelect
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onSelect: (v: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((s) => !s)}
        className="flex items-center gap-1.5 transition-colors hover:text-white"
      >
        {icon}
        <span>{label}:</span>
        <span className="font-medium text-[#a78bfa]">{value}</span>
        <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="absolute right-0 top-full z-30 mt-1 min-w-[160px] overflow-hidden rounded-lg border border-white/[0.08] bg-[#1a1a1b] shadow-xl">
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => {
                onSelect(o.value);
                setOpen(false);
              }}
              className={cn(
                "flex w-full items-center px-3 py-2 text-left text-[12.5px] transition-colors",
                o.value === value
                  ? "bg-[#7b61ff]/15 text-white"
                  : "text-white/75 hover:bg-white/[0.04] hover:text-white"
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PageBtn({
  active,
  disabled,
  onClick,
  children
}: {
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "grid h-9 min-w-9 place-items-center rounded-full px-2 text-[14px] font-semibold transition-colors",
        active
          ? "bg-[#7b61ff] text-white"
          : "bg-white/[0.03] text-white/65 hover:bg-white/[0.08] hover:text-white",
        disabled && "cursor-not-allowed opacity-30 hover:bg-white/[0.03]"
      )}
    >
      {children}
    </button>
  );
}

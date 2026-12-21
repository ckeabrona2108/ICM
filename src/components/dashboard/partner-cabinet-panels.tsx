"use client";

import { DashboardEmptyState } from "@/components/layout/dashboard-shell";
import Link from "next/link";
import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Disc3, Hourglass, Users, Wallet, X } from "lucide-react";

import { PartnerCoverImage } from "@/components/dashboard/partner-cover-image";
import { formatRubCurrency } from "@/lib/currency-format";
import type { PartnerCabinetArtist, PartnerCabinetRelease } from "@/lib/partner-cabinet";
import { cn } from "@/lib/utils";

const numberFormat = new Intl.NumberFormat("ru-RU");
const cardClass = "rounded-[24px] border border-white/[0.07] bg-white/[0.03]";
const accentTint = (percent: number) => `color-mix(in srgb, var(--ux-accent) ${percent}%, transparent)`;

type Panel = "artists" | "live" | "moderation" | "income";

const STATUS_LABEL: Record<PartnerCabinetRelease["status"], { label: string; className: string }> = {
  approved: { label: "На площадках", className: "bg-white/[0.05] text-emerald-200" },
  moderation: { label: "На модерации", className: "bg-white/[0.05] text-sky-200" },
  changes: { label: "Нужны правки", className: "bg-white/[0.05] text-amber-200" }
};

function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function StatTile({
  icon: Icon,
  label,
  value,
  hint,
  onClick
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(cardClass, "group flex w-full items-start gap-3 p-4 text-left transition hover:border-white/[0.16] sm:p-5")}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[var(--ux-accent)]" style={{ background: accentTint(16) }}>
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] text-white/50">{label}</span>
        <span className="mt-0.5 block text-[22px] font-semibold leading-tight tabular-nums text-white">{value}</span>
        <span className="mt-0.5 block text-[12px] text-white/45">{hint ?? "Подробнее"}</span>
      </span>
      <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-white/25 transition group-hover:translate-x-0.5 group-hover:text-white/60" />
    </button>
  );
}

function ReleaseRow({ release, metric }: { release: PartnerCabinetRelease; metric: "streams" | "income" | "status" }) {
  const status = STATUS_LABEL[release.status];
  return (
    <Link href={`/dashboard/releases/${release.id}`} className="flex items-center gap-3 rounded-2xl px-2 py-2 transition hover:bg-white/[0.04]">
      <PartnerCoverImage url={release.coverUrl} className="h-11 w-11 rounded-xl" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold text-white">{release.title}</span>
        <span className="block truncate text-[12px] text-white/45">{release.artist}</span>
        {metric === "status" && release.queueLine ? (
          <span className="mt-0.5 block text-[12px] leading-snug text-[var(--ux-accent)]">{release.queueLine}</span>
        ) : null}
      </span>
      {metric === "status" ? (
        <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-semibold", status.className)}>{status.label}</span>
      ) : (
        <span className="shrink-0 text-right">
          <span className="block text-[14px] font-semibold tabular-nums text-white">
            {metric === "income" ? formatRubCurrency(release.income) : numberFormat.format(release.streams30d)}
          </span>
          <span className="block text-[11.5px] tabular-nums text-white/40">
            {metric === "income" ? `${numberFormat.format(release.streams30d)} прослуш.` : formatRubCurrency(release.income)}
          </span>
        </span>
      )}
    </Link>
  );
}

function ArtistRow({ artist, topStreams }: { artist: PartnerCabinetArtist; topStreams: number }) {
  return (
    <Link
      href={`/dashboard/partner/artists/${encodeURIComponent(artist.name.toLowerCase())}`}
      className="flex items-center gap-3 rounded-2xl px-2 py-2.5 transition hover:bg-white/[0.04]"
    >
      <PartnerCoverImage url={artist.coverUrl} className="h-11 w-11 rounded-full" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold text-white">{artist.name}</span>
        <span className="mt-0.5 block text-[12px] text-white/45">
          {artist.live} {plural(artist.live, "релиз", "релиза", "релизов")} на площадках
          {artist.onModeration > 0 ? <span className="text-sky-300"> · {artist.onModeration} на модерации</span> : null}
        </span>
        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
          <span
            className="block h-full rounded-full bg-[var(--ux-accent)]"
            style={{ width: `${Math.round((artist.streams30d / topStreams) * 100)}%` }}
          />
        </span>
      </span>
      <span className="w-[80px] shrink-0 text-right">
        <span className="block text-[14px] font-semibold tabular-nums text-white">{numberFormat.format(artist.streams30d)}</span>
        <span className="block text-[11.5px] text-white/40">
          прослуш.
        </span>
      </span>
      <span className="hidden w-[96px] shrink-0 text-right sm:block">
        <span className="block text-[14px] tabular-nums text-white">{formatRubCurrency(artist.income)}</span>
        <span className="block text-[11.5px] tabular-nums text-white/40">{artist.incomeShare}% дохода</span>
      </span>
    </Link>
  );
}

function Modal({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  return createPortal(
    <div className="dashboard-ui fixed inset-0 z-[140] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[86vh] w-full max-w-[720px] flex-col overflow-hidden rounded-t-[28px] border border-white/[0.09] bg-[#141624] shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:rounded-[24px]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-[18px] font-semibold text-white">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-[12.5px] text-white/45">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="grid h-9 w-9 place-items-center rounded-xl text-white/55 hover:bg-white/[0.06] hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-3 py-3 sm:px-4">{children}</div>
      </div>
    </div>,
    document.body
  );
}

function Empty({ text }: { text: string }) {
  return <DashboardEmptyState compact icon={Users} title="Пока пусто" description={text} />;
}

/**
 * The partner's four figures as buttons: each opens the list behind it (artists of the label,
 * releases on the stores, on moderation, income by release), plus a short artists block on the page.
 */
export function PartnerCabinetPanels({
  artists,
  releases,
  totals
}: {
  artists: PartnerCabinetArtist[];
  releases: PartnerCabinetRelease[];
  totals: { artists: number; releases: number; live: number; onModeration: number; changes: number; income: number };
}) {
  const [panel, setPanel] = React.useState<Panel | null>(null);
  const close = React.useCallback(() => setPanel(null), []);
  const topStreams = Math.max(1, ...artists.map((artist) => artist.streams30d));
  const live = releases.filter((release) => release.status === "approved");
  const waiting = releases.filter((release) => release.status !== "approved");
  const byIncome = [...releases].filter((release) => release.income > 0).sort((a, b) => b.income - a.income);
  const preview = artists.slice(0, 5);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={Users} label="Артистов" value={numberFormat.format(totals.artists)} hint="Открыть список" onClick={() => setPanel("artists")} />
        <StatTile
          icon={Disc3}
          label="На площадках"
          value={numberFormat.format(totals.live)}
          hint={`из ${numberFormat.format(totals.releases)} ${plural(totals.releases, "отправленного", "отправленных", "отправленных")}`}
          onClick={() => setPanel("live")}
        />
        <StatTile
          icon={Hourglass}
          label="На модерации"
          value={numberFormat.format(totals.onModeration)}
          hint={totals.changes > 0 ? `и ${totals.changes} ждут правок` : "Открыть список"}
          onClick={() => setPanel("moderation")}
        />
        <StatTile icon={Wallet} label="Доход за всё время" value={formatRubCurrency(totals.income)} hint="По релизам" onClick={() => setPanel("income")} />
      </div>

      <section className={cn(cardClass, "p-5 sm:p-6")}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[17px] font-semibold text-white">Артисты лейбла</h2>
          {artists.length > preview.length ? (
            <button type="button" onClick={() => setPanel("artists")} className="text-[13px] font-semibold text-[var(--ux-accent)] hover:opacity-80">
              Все {artists.length} →
            </button>
          ) : (
            <p className="text-[12.5px] text-white/45">прослушивания за 30 дней</p>
          )}
        </div>
        {preview.length === 0 ? (
          <Empty text="Артисты появятся, когда вы отправите первый релиз на модерацию." />
        ) : (
          <div className="mt-3 space-y-1">
            {preview.map((artist) => (
              <ArtistRow key={artist.name} artist={artist} topStreams={topStreams} />
            ))}
          </div>
        )}
      </section>

      {panel === "artists" ? (
        <Modal title="Артисты лейбла" subtitle="Прослушивания за 30 дней · нажмите на артиста, чтобы открыть его страницу" onClose={close}>
          {artists.length === 0 ? (
            <Empty text="Артистов пока нет." />
          ) : (
            artists.map((artist) => <ArtistRow key={artist.name} artist={artist} topStreams={topStreams} />)
          )}
          <p className="px-3 pb-2 pt-3 text-[12px] text-white/35">Скоро: аватарки и соцсети артистов.</p>
        </Modal>
      ) : null}
      {panel === "live" ? (
        <Modal title="На площадках" subtitle={`${live.length} ${plural(live.length, "релиз", "релиза", "релизов")} · прослушивания за 30 дней`} onClose={close}>
          {live.length === 0 ? <Empty text="Пока ни один релиз не вышел." /> : live.map((release) => <ReleaseRow key={release.id} release={release} metric="streams" />)}
        </Modal>
      ) : null}
      {panel === "moderation" ? (
        <Modal title="На модерации и на правках" subtitle="Релизы, которые ещё не вышли" onClose={close}>
          {waiting.length === 0 ? <Empty text="Все отправленные релизы уже приняты." /> : waiting.map((release) => <ReleaseRow key={release.id} release={release} metric="status" />)}
        </Modal>
      ) : null}
      {panel === "income" ? (
        <Modal title="Доход по релизам" subtitle={`Всего ${formatRubCurrency(totals.income)} за всё время`} onClose={close}>
          {byIncome.length === 0 ? <Empty text="Дохода пока нет: он появится с первым отчётом площадок." /> : byIncome.map((release) => <ReleaseRow key={release.id} release={release} metric="income" />)}
        </Modal>
      ) : null}
    </>
  );
}

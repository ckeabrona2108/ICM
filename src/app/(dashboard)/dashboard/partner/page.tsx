import Link from "next/link";
import type * as React from "react";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { CalendarClock, Disc3, Globe, Headphones, Hourglass, ShieldCheck, Upload, Users, Wallet } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PartnerCopyButton } from "@/components/dashboard/partner-copy-button";
import { PartnerCoverImage } from "@/components/dashboard/partner-cover-image";
import { authOptions } from "@/lib/auth";
import { formatRubCurrency } from "@/lib/currency-format";
import { getActivePartnerAccount, moscowMonthBounds } from "@/lib/partner-account";
import { loadPartnerCabinet, type PartnerCabinetView } from "@/lib/partner-cabinet";
import { prisma } from "@/lib/prisma";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const MONTHS_GENITIVE = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

const numberFormat = new Intl.NumberFormat("ru-RU");
const cardClass = "rounded-[24px] border border-white/[0.07] bg-white/[0.03] p-5 sm:p-6";
const accentTint = (percent: number) => `color-mix(in srgb, var(--ux-accent) ${percent}%, transparent)`;

function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const releasesWord = (count: number) => plural(count, "релиз", "релиза", "релизов");
const daysWord = (count: number) => plural(count, "день", "дня", "дней");

/** +12% / −8% against the previous 30 days; nothing when there is no earlier figure to compare with. */
function Trend({ now, before, plain = false }: { now: number; before: number; plain?: boolean }) {
  if (before <= 0) return null;
  const change = Math.round(((now - before) / before) * 100);
  return (
    <span
      className={cn(
        "inline-flex items-center text-[12px] font-semibold tabular-nums",
        !plain && "rounded-full px-2 py-0.5",
        change >= 0 ? "text-emerald-300" : "text-rose-300",
        !plain && (change >= 0 ? "bg-emerald-400/10" : "bg-rose-400/10")
      )}
    >
      {change >= 0 ? "+" : "−"}
      {Math.abs(change)}%
    </span>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  hint
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint?: React.ReactNode;
}) {
  return (
    <div className={cn(cardClass, "flex items-start gap-3 p-4 sm:p-5")}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[var(--ux-accent)]" style={{ background: accentTint(16) }}>
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0">
        <p className="text-[12.5px] text-white/50">{label}</p>
        <p className="mt-0.5 text-[22px] font-semibold leading-tight tabular-nums text-white">{value}</p>
        {hint ? <p className="mt-0.5 text-[12px] text-white/45">{hint}</p> : null}
      </div>
    </div>
  );
}

/** Month plan as a ring: accepted releases out of the minimum. */
function PlanRing({ done, total, tone }: { done: number; total: number; tone: "ok" | "warn" | "accent" }) {
  const radius = 42;
  const length = 2 * Math.PI * radius;
  const share = Math.min(1, total > 0 ? done / total : 0);
  const color = tone === "ok" ? "#34d399" : tone === "warn" ? "#fbbf24" : "var(--ux-accent)";
  return (
    <div className="relative h-[108px] w-[108px] shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="9" className="stroke-white/[0.08]" />
        {share > 0 ? (
          <circle
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            strokeWidth="9"
            strokeLinecap="round"
            stroke={color}
            strokeDasharray={`${share * length} ${length}`}
          />
        ) : null}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <span>
          <span className="block text-[26px] font-semibold leading-none tabular-nums text-white">{done}</span>
          <span className="mt-1 block text-[11.5px] text-white/45">из {total}</span>
        </span>
      </div>
    </div>
  );
}

/** Streams per day as a soft area line, drawn on the server. */
function StreamsChart({ daily }: { daily: PartnerCabinetView["daily"] }) {
  const width = 600;
  const height = 120;
  const max = Math.max(1, ...daily.map((day) => day.streams));
  const step = daily.length > 1 ? width / (daily.length - 1) : width;
  const points = daily.map((day, index) => [index * step, height - 6 - (day.streams / max) * (height - 18)] as const);
  const line = points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${width},${height} L0,${height} Z`;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="h-[120px] w-full" aria-hidden>
      <defs>
        <linearGradient id="partner-streams-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--ux-accent)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--ux-accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#partner-streams-fill)" />
      <path d={line} fill="none" stroke="var(--ux-accent)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Cover({ url, size = "h-11 w-11", rounded = "rounded-xl" }: { url: string | null; size?: string; rounded?: string }) {
  return <PartnerCoverImage url={url} className={cn(size, rounded)} />;
}

export default async function PartnerCabinetPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  const now = new Date();
  const view = await loadPartnerCabinet(prisma, partner, now);
  const monthName = MONTHS[Number(view.month.slice(5, 7)) - 1] ?? "этот месяц";
  const planDone = view.acceptedThisMonth >= view.minimum;
  const planTone = planDone ? "ok" : view.warnedForPreviousMonth ? "warn" : "accent";
  const daysLeft = Math.max(1, Math.ceil((moscowMonthBounds(view.month).end.getTime() - now.getTime()) / 86_400_000));
  const left = Math.max(0, view.minimum - view.acceptedThisMonth);
  const since = new Date(partner.createdAt);
  const sinceLabel = `${since.getDate()} ${MONTHS_GENITIVE[since.getMonth()]} ${since.getFullYear()}`;
  const light = partner.theme === "light";
  const topStreams = Math.max(1, ...view.artists.map((artist) => artist.streams30d));

  return (
    <DashboardShell>
      {/* Brand card: whose cabinet this is, its address and the code on every release. */}
      <section className="relative overflow-hidden rounded-[28px] border border-white/[0.08]">
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background: partner.coverUrl
              ? `url(${JSON.stringify(partner.coverUrl)}) center / cover no-repeat`
              : `radial-gradient(120% 140% at 0% 0%, ${accentTint(light ? 22 : 38)}, transparent 60%), radial-gradient(90% 120% at 100% 100%, ${accentTint(light ? 12 : 22)}, transparent 55%)`
          }}
        />
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background: light
              ? "linear-gradient(100deg, rgba(255,255,255,0.94) 0%, rgba(255,255,255,0.86) 55%, rgba(255,255,255,0.7) 100%)"
              : partner.coverUrl
                ? "linear-gradient(100deg, rgba(8,10,20,0.92) 0%, rgba(8,10,20,0.78) 55%, rgba(8,10,20,0.6) 100%)"
                : "linear-gradient(180deg, rgba(10,12,24,0.35), rgba(10,12,24,0.6))"
          }}
        />
        <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0">
            <div className="flex items-center gap-4">
              {partner.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- partner logo from our storage
                <img
                  src={partner.logoUrl}
                  alt=""
                  className="h-16 w-16 shrink-0 rounded-2xl border border-white/[0.12] bg-black/30 object-contain p-1.5 sm:h-[72px] sm:w-[72px]"
                />
              ) : null}
              <div className="min-w-0">
                <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--ux-accent)]">Партнёрский кабинет</p>
                <h1 className="mt-1 truncate text-[28px] font-semibold leading-tight text-white sm:text-[34px]">{partner.brandName}</h1>
                <p className="mt-1 text-[13.5px] text-white/60">{partner.tagline || "Лейбл-партнёр ICECREAMMUSIC"}</p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-2 text-[12.5px]">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-black/20 px-3 py-1.5 text-white/75">
                <Globe className="h-3.5 w-3.5 text-white/45" />
                {view.host}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-black/20 px-3 py-1.5 text-white/75">
                <CalendarClock className="h-3.5 w-3.5 text-white/45" />
                Партнёр с {sinceLabel}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/20 bg-emerald-400/10 px-3 py-1.5 text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Загрузка релизов бесплатна
              </span>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link
                href="/dashboard/releases/new"
                className="inline-flex h-11 items-center gap-2 rounded-2xl bg-[var(--ux-accent)] px-5 text-[14px] font-semibold text-white hover:opacity-90"
              >
                <Upload className="h-4 w-4" />
                Загрузить релиз
              </Link>
              <Link
                href="/dashboard/releases"
                className="inline-flex h-11 items-center rounded-2xl border border-white/[0.12] bg-black/20 px-5 text-[14px] font-semibold text-white/85 hover:text-white"
              >
                Все релизы
              </Link>
            </div>
          </div>

          <div className="w-full rounded-[22px] border border-white/[0.1] bg-black/30 p-5 backdrop-blur-md lg:w-[360px]">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[12.5px] text-white/55">Вам присвоен партнёрский код</p>
              <PartnerCopyButton value={partner.releaseCode} label="Скопировать партнёрский код" className="h-8 px-2.5 text-[12px]" />
            </div>
            <p
              className={cn(
                "mt-3 break-all font-mono font-semibold leading-none tracking-[0.08em] text-white",
                partner.releaseCode.length > 12 ? "text-[22px]" : partner.releaseCode.length > 8 ? "text-[27px]" : "text-[32px]"
              )}
            >
              {partner.releaseCode}
            </p>
            <p className="mt-3 text-[12.5px] leading-relaxed text-white/50">
              Ставится на каждый ваш релиз автоматически: по нему модерация и отчёты видят, что релиз от {partner.brandName}.
            </p>
          </div>
        </div>
      </section>

      {/* Month plan and streams. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
        <section className={cn(cardClass, "flex items-center gap-5")}>
          <PlanRing done={view.acceptedThisMonth} total={view.minimum} tone={planTone} />
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-white">План на {monthName}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-white/55">
              {planDone
                ? `Выполнен: принято ${view.acceptedThisMonth} ${releasesWord(view.acceptedThisMonth)}. Загрузка остаётся бесплатной.`
                : view.warnedForPreviousMonth
                  ? `Осталось ${left} ${releasesWord(left)} за ${daysLeft} ${daysWord(daysLeft)}. Прошлый месяц не выполнен: если и этот не выйдет, кабинет станет обычным.`
                  : `Нужно ещё ${left} ${releasesWord(left)}, принятых модерацией. До конца месяца ${daysLeft} ${daysWord(daysLeft)}.`}
            </p>
          </div>
        </section>

        <section className={cardClass}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[13px] text-white/50">Прослушивания за 30 дней</p>
              <div className="mt-1 flex items-center gap-2.5">
                <span className="text-[30px] font-semibold leading-none tabular-nums text-white">
                  {numberFormat.format(view.totals.streams30d)}
                </span>
                <Trend now={view.totals.streams30d} before={view.totals.streamsPrev30d} />
              </div>
            </div>
            <Link href="/dashboard/statistics" className="text-[13px] font-medium text-white/55 hover:text-white">
              Аналитика →
            </Link>
          </div>
          <div className="mt-3">
            {view.totals.streams30d > 0 ? (
              <StreamsChart daily={view.daily} />
            ) : (
              <p className="py-8 text-center text-[13px] text-white/45">Площадки ещё не прислали статистику за этот период.</p>
            )}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Users} label="Артистов" value={numberFormat.format(view.totals.artists)} />
        <Stat
          icon={Disc3}
          label="На площадках"
          value={numberFormat.format(view.totals.live)}
          hint={`из ${numberFormat.format(view.totals.releases)} ${plural(view.totals.releases, "релиза", "релизов", "релизов")}`}
        />
        <Stat icon={Hourglass} label="На модерации" value={numberFormat.format(view.totals.onModeration)} />
        <Stat icon={Wallet} label="Доход за всё время" value={formatRubCurrency(view.totals.income)} />
      </div>

      {view.artists.length === 0 ? (
        <section className={cn(cardClass, "text-center")}>
          <p className="text-[16px] font-semibold text-white">Загрузите первый релиз</p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-white/55">
            Здесь появится сводка по каждому артисту лейбла: релизы, прослушивания и доход.
          </p>
        </section>
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <section className={cardClass}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[17px] font-semibold text-white">Артисты лейбла</h2>
              <p className="text-[12.5px] text-white/45">прослушивания за 30 дней</p>
            </div>
            <ul className="mt-4 space-y-1">
              {view.artists.map((artist) => (
                <li key={artist.name}>
                  <Link
                    href={`/dashboard/releases?q=${encodeURIComponent(artist.name)}`}
                    className="flex items-center gap-3 rounded-2xl px-2 py-2.5 transition hover:bg-white/[0.04]"
                  >
                    <Cover url={artist.coverUrl} rounded="rounded-full" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold text-white">{artist.name}</span>
                      <span className="mt-0.5 block text-[12px] text-white/45">
                        {artist.live} из {artist.releases} на площадках
                        {artist.onModeration > 0 ? <span className="text-amber-200"> · {artist.onModeration} на модерации</span> : null}
                      </span>
                      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                        <span
                          className="block h-full rounded-full bg-[var(--ux-accent)]"
                          style={{ width: `${Math.round((artist.streams30d / topStreams) * 100)}%` }}
                        />
                      </span>
                    </span>
                    <span className="w-[84px] shrink-0 text-right">
                      <span className="block text-[14px] font-semibold tabular-nums text-white">{numberFormat.format(artist.streams30d)}</span>
                      <span className="block text-[11.5px] text-white/40">
                        {artist.streamsPrev30d > 0 ? <Trend now={artist.streams30d} before={artist.streamsPrev30d} plain /> : "прослуш."}
                      </span>
                    </span>
                    <span className="hidden w-[96px] shrink-0 text-right sm:block">
                      <span className="block text-[14px] tabular-nums text-white">{formatRubCurrency(artist.income)}</span>
                      <span className="block text-[11.5px] tabular-nums text-white/40">{artist.incomeShare}% дохода</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section className={cardClass}>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[17px] font-semibold text-white">Топ релизов</h2>
              <p className="text-[12.5px] text-white/45">за 30 дней</p>
            </div>
            {view.topReleases.length === 0 ? (
              <div className="mt-6 flex flex-col items-center gap-2 py-6 text-center">
                <Headphones className="h-7 w-7 text-white/25" />
                <p className="max-w-[260px] text-[13px] text-white/50">Топ появится, когда площадки пришлют статистику по вышедшим релизам.</p>
              </div>
            ) : (
              <ol className="mt-4 space-y-1">
                {view.topReleases.map((release, index) => (
                  <li key={release.id}>
                    <Link
                      href={`/dashboard/releases/${release.id}`}
                      className="flex items-center gap-3 rounded-2xl px-2 py-2 transition hover:bg-white/[0.04]"
                    >
                      <span
                        className={cn(
                          "w-5 shrink-0 text-center text-[13px] font-semibold tabular-nums",
                          index === 0 ? "text-[var(--ux-accent)]" : "text-white/35"
                        )}
                      >
                        {index + 1}
                      </span>
                      <Cover url={release.coverUrl} size="h-12 w-12" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-semibold text-white">{release.title}</span>
                        <span className="block truncate text-[12px] text-white/45">{release.artist}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-[14px] font-semibold tabular-nums text-white">{numberFormat.format(release.streams30d)}</span>
                        <span className="block text-[11.5px] tabular-nums text-white/40">{formatRubCurrency(release.income)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </DashboardShell>
  );
}

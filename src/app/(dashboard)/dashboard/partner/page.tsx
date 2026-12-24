import { getPartnerLegacyIntro } from "@/lib/legacy/intro";
import { readExperience } from "@/lib/partner-experience-server";
import { withCabinetAppearance } from "@/lib/partner-appearance-server";
import Link from "next/link";
import { Suspense } from "react";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { AlertTriangle, BarChart3, CalendarClock, Globe, Headphones, Info, ListMusic, Mic, ShieldCheck, TrendingDown, TrendingUp, Upload } from "lucide-react";

import { CabinetNoticeBanner } from "@/components/dashboard/cabinet-notice-banner";
import { PartnerCabinetPanels } from "@/components/dashboard/partner-cabinet-panels";
import { PartnerCopyButton } from "@/components/dashboard/partner-copy-button";
import { PartnerCoverImage } from "@/components/dashboard/partner-cover-image";
import { PartnerSetupWizard } from "@/components/dashboard/partner-setup-wizard";
import { PartnerWelcome } from "@/components/dashboard/partner-welcome";
import { PartnerWorkbench } from "@/components/dashboard/partner-workbench";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { LuckyWheelBanner } from "@/components/lucky-wheel/lucky-wheel-banner";
import { authOptions } from "@/lib/auth";
import { readCabinetNotice, visibleCabinetNotice } from "@/lib/cabinet-notice";
import { formatRubCurrency } from "@/lib/currency-format";
import { getActivePartnerAccount, moscowMonthBounds, shiftMonth } from "@/lib/partner-account";
import { readPartnerOverviewMetrics } from "@/lib/partner-analytics";
import { loadPartnerCabinet, type PartnerCabinetView, type PartnerGrowthRow } from "@/lib/partner-cabinet";
import { readPartnerOnboarding } from "@/lib/partner-onboarding";
import { relativeDayLabel } from "@/lib/partner-release-plan";
import { readShowcaseLegacyAwards } from "@/lib/legacy/service";
import { readShowcaseCabinet, readShowcasePreview } from "@/lib/partner-showcase";
import { partnerSiteUrl } from "@/lib/partner-site";
import { prisma } from "@/lib/prisma";
import { getPromoReleasesForUser, type PromoReleaseListItem } from "@/lib/promo-service";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const MONTHS = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"];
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

/** Streams per report day as a soft area line, drawn on the server. */
/** «Кто растёт»: the label's artists week against week, gains first, then the ones slipping. */
function GrowthList({ title, rows, tone }: { title: string; rows: PartnerGrowthRow[]; tone: "up" | "down" }) {
  const Icon = tone === "up" ? TrendingUp : TrendingDown;
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.12em] text-white/45">
        <Icon className={cn("h-3.5 w-3.5", tone === "up" ? "text-emerald-300" : "text-rose-300")} /> {title}
      </p>
      <ul className="mt-2 grid gap-1">
        {rows.map((row) => (
          <li key={row.name} className="flex items-center gap-3 rounded-xl px-2 py-2">
            <PartnerCoverImage url={row.coverUrl} className="h-10 w-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-white">{row.name}</p>
              <p className="text-[12.5px] tabular-nums text-white/50">
                {numberFormat.format(row.week)} за неделю · было {numberFormat.format(row.prevWeek)}
              </p>
            </div>
            <span
              className={cn(
                "shrink-0 rounded-full bg-white/[0.05] px-2 py-0.5 text-[12px] font-semibold tabular-nums",
                tone === "up" ? "text-emerald-200" : "text-rose-200"
              )}
            >
              {row.changePercent === null ? "новый" : `${row.changePercent > 0 ? "+" : "−"}${Math.abs(row.changePercent)}%`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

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

export default async function PartnerCabinetPage({ searchParams }: { searchParams?: { setup?: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await withCabinetAppearance(prisma, await getActivePartnerAccount(prisma, session.user.id));
  if (!partner) redirect("/dashboard");

  const now = new Date();
  const showcaseEnabled = process.env.PARTNERS_V2_ENABLED === "true";
  const [view, notice, partnerNotice, onboarding, metrics, showcase, promo] = await Promise.all([
    loadPartnerCabinet(prisma, partner, now),
    readCabinetNotice(prisma).then(visibleCabinetNotice),
    readCabinetNotice(prisma, "partners").then(visibleCabinetNotice),
    readPartnerOnboarding(prisma, partner.id),
    showcaseEnabled ? readPartnerOverviewMetrics(partner).catch(() => null) : null,
    showcaseEnabled ? readShowcaseCabinet(partner.id).catch(() => null) : null,
    getPromoReleasesForUser(prisma, partner.userId).catch(() => [] as PromoReleaseListItem[])
  ]);
  // Editorial pitching in the label's name: releases still in time, the nearest deadline first.
  const pitchable = promo
    .filter((release) => release.isPromoAvailable && !release.pitchingLate && release.pitchingDeadline)
    .sort((a, b) => (a.pitchingDeadline ?? "").localeCompare(b.pitchingDeadline ?? ""));
  const pitched = promo.filter((release) => release.alreadySubmitted).length;
  const experience = showcaseEnabled ? await readExperience(partner.id) : null;
  const setup = showcaseEnabled && showcase && (searchParams?.setup === "1" || (!showcase.draft && !onboarding));
  const monthName = MONTHS[Number(view.month.slice(5, 7)) - 1] ?? "этом месяце";
  const paused = view.planPaused;
  const planDone = paused || view.acceptedThisMonth >= view.minimum;
  const nextPauseName =
    view.nextPausedMonth && view.nextPausedMonth === shiftMonth(view.month, 1) ? MONTHS[Number(view.nextPausedMonth.slice(5, 7)) - 1] : null;
  const daysLeft = Math.max(1, Math.ceil((moscowMonthBounds(view.month).end.getTime() - now.getTime()) / 86_400_000));
  const left = Math.max(0, view.minimum - view.acceptedThisMonth);
  const since = new Date(partner.createdAt);
  const sinceLabel = `${since.getDate()} ${MONTHS_GENITIVE[since.getMonth()]} ${since.getFullYear()}`;
  // The cabinet is dark only.
  const light = false;
  const change = view.totals.streamsChangePercent;
  const sendByText =
    !paused && !planDone && view.deadline.sendBy
      ? view.deadline.passed
        ? " Отправленные сейчас релизы модерация уже не успеет принять в этом месяце."
        : ` Чтобы релиз приняли в этом месяце, отправьте его до ${relativeDayLabel(view.deadline.sendBy, now)}, 18:00.`
      : "";

  return (
    <DashboardShell>
      {setup ? (
        <PartnerSetupWizard
          partnerId={partner.id}
          accountSlug={partner.slug}
          brandName={showcase?.draft?.brandName ?? partner.brandName}
          saved={experience?.draft ?? null}
          legacy={await getPartnerLegacyIntro(partner.id)}
          previousSurvey={experience?.survey ?? (onboarding ? {releaseMode:onboarding.releaseMode??undefined,releaseChannel:onboarding.releaseChannel??undefined,artists:onboarding.artistsPerMonth??undefined,releases:onboarding.releasesPerMonth??undefined} : undefined)}
          previewData={{
            existing: showcase?.draft ? await readShowcasePreview(partner) : null,
            siteUrl: partnerSiteUrl(partner.slug),
            published: Boolean(showcase?.publishedSlug),
            awards: await readShowcaseLegacyAwards(prisma, partner.slug).catch(() => [])
          }}
          initialDetails={{accent:showcase?.draft?.accent, schedule:showcase?.draft?.schedule, studio:showcase?.draft?.studioDetails}}
          initialSpecialties={onboarding?.specialties.length ? onboarding.specialties : showcase?.draft?.specialties ?? []}
          draft={showcase?.draft ?? null}
          initialArtists={onboarding?.artistsPerMonth ?? null}
          initialReleases={onboarding?.releasesPerMonth ?? null}
          existingServices={showcase?.services.filter((item) => !item.archived).map(({ slug, title }) => ({ slug, title })) ?? []}
        />
      ) : null}
      {showcaseEnabled ? (
        <PartnerWorkbench
          partnerId={partner.id}
          logoUrl={partner.logoUrl}
          hasPortfolio={Boolean(showcase?.portfolio.length)}
          survey={experience?.survey}
          brand={partner.brandName}
          specialties={onboarding?.specialties.length ? onboarding.specialties : showcase?.draft?.specialties ?? []}
          setupComplete={Boolean(onboarding?.specialties.length || showcase?.draft?.specialties.length)}
          showcaseReady={Boolean(showcase?.publishedSlug || (
            showcase?.draft?.summary
            && (showcase.draft.coverUrl || showcase.draft.logoUrl || showcase.draft.photos.length)
          ))}
          publishedSlug={showcase?.publishedSlug ?? null}
          siteUrl={partnerSiteUrl(partner.slug)}
          reviewStatus={showcase?.reviewStatus ?? "empty"}
          serviceCount={showcase?.services.filter((service) => !service.archived).length ?? 0}
          services={showcase?.services.filter((service) => !service.archived && !service.hidden && service.visible) ?? []}
          newRequests={metrics?.newRequests ?? null}
          activeProjects={metrics?.activeProjects ?? null}
          showcaseViews={metrics?.showcaseViews ?? null}
        />
      ) : onboarding ? null : (
        <PartnerWelcome
          userName={session.user.name ?? null}
          brandName={partner.brandName}
          logoUrl={partner.logoUrl}
          releaseCode={partner.customReleaseCode}
          accent="#7b61ff"
        />
      )}
      {notice ? <CabinetNoticeBanner notice={notice} /> : null}
      {partnerNotice ? <CabinetNoticeBanner notice={partnerNotice} dismissKey="icm-partner-notice-dismissed" /> : null}

      {view.totals.changes > 0 ? (
        <Link
          href="/dashboard/changes-required"
          className="flex items-center gap-3 rounded-[24px] border border-amber-400/30 bg-amber-400/[0.07] px-4 py-3 transition hover:border-amber-400/50"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-300" />
          <span className="min-w-0 flex-1 text-[14px] text-amber-100">
            <b className="font-semibold">
              {view.totals.changes} {releasesWord(view.totals.changes)} {view.totals.changes === 1 ? "ждёт" : "ждут"} правок
            </b>
            <span className="text-amber-100/70"> — модерация оставила замечания</span>
          </span>
          <span className="shrink-0 text-[13px] font-semibold text-amber-300">Исправить →</span>
        </Link>
      ) : null}

      <Suspense fallback={null}>
        <LuckyWheelBanner userId={session.user.id} />
      </Suspense>

      {/* Brand card: whose cabinet this is, its address and the code on every release. */}
      <section id="privileges" className="relative scroll-mt-24 overflow-hidden rounded-[24px] border border-white/[0.08]">
        <div
          aria-hidden
          className="absolute inset-0"
          // The partner's picture already lies behind the whole page header: the card only adds a tint.
          style={{
            background: `radial-gradient(120% 140% at 0% 0%, ${accentTint(light ? 18 : partner.coverUrl ? 26 : 38)}, transparent 60%), radial-gradient(90% 120% at 100% 100%, ${accentTint(light ? 10 : 18)}, transparent 55%)`
          }}
        />
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background: light
              ? "linear-gradient(100deg, rgba(255,255,255,0.94) 0%, rgba(255,255,255,0.86) 55%, rgba(255,255,255,0.7) 100%)"
              : partner.coverUrl
                ? "linear-gradient(180deg, rgba(10,12,24,0.45), rgba(10,12,24,0.7))"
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
                {showcaseEnabled ? (
                  <>
                    <h2 className="text-[24px] font-semibold leading-tight text-white sm:text-[30px]">Партнёрская дистрибуция</h2>
                    <p className="mt-1 text-[13.5px] text-white/60">Условия выпуска музыки, ссылки и прогресс за месяц.</p>
                  </>
                ) : (
                  <>
                    <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--ux-accent)]">Партнёрский кабинет</p>
                    <h1 className="mt-1 truncate text-[28px] font-semibold leading-tight text-white sm:text-[34px]">{partner.brandName}</h1>
                    <p className="mt-1 text-[13.5px] text-white/60">{partner.tagline || "Лейбл-партнёр ICECREAMMUSIC"}</p>
                  </>
                )}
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
                Загрузка бесплатна · приоритет в поддержке и модерации
              </span>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link
                href="/dashboard/releases/new"
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--ux-accent)] px-5 text-[14px] font-semibold text-white hover:opacity-90"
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
              {!showcaseEnabled ? <Link
                href="/dashboard/studio"
                className="inline-flex h-11 items-center gap-2 rounded-2xl border border-white/[0.12] bg-black/20 px-5 text-[14px] font-semibold text-white/85 hover:text-white"
              >
                <Mic className="h-4 w-4" />
                Запись на студию
              </Link> : null}
            </div>
          </div>

          <div className="w-full rounded-[24px] border border-white/[0.1] bg-black/30 p-5 lg:w-[360px]">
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

      {/* The month's minimum, said plainly. */}
      <div
        className={cn(
          "flex items-start gap-3 rounded-[20px] border px-4 py-3.5",
          planDone
            ? "border-white/10 bg-white/[0.05]"
            : view.warnedForPreviousMonth
              ? "border-white/10 bg-white/[0.05]"
              : "border-white/[0.08] bg-white/[0.03]"
        )}
      >
        <Info className={cn("mt-0.5 h-5 w-5 shrink-0", planDone ? "text-emerald-300" : view.warnedForPreviousMonth ? "text-amber-300" : "text-[var(--ux-accent)]")} />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-white">
            {paused
              ? `В ${monthName} план не действует — каникулы`
              : `Принято в ${monthName}: ${view.acceptedThisMonth} из ${view.minimum}${planDone ? " — условие выполнено" : ""}`}
          </p>
          <p className="mt-0.5 text-[13px] leading-relaxed text-white/55">
            {paused
              ? `Этот месяц не считается: ни предупреждений, ни отключения кабинета. Загрузка остаётся бесплатной, релизы можно отправлять как обычно${view.acceptedThisMonth > 0 ? ` (уже принято: ${view.acceptedThisMonth})` : ""}.`
              : planDone
              ? `Загрузка релизов в этом месяце остаётся бесплатной.${nextPauseName ? ` В ${nextPauseName} план не действует — каникулы.` : ""}`
              : view.warnedForPreviousMonth
                ? `В прошлом месяце условие не выполнено. Если и в этом будет меньше ${view.minimum} принятых релизов, кабинет станет обычным: релизы останутся, новые будут платными. Осталось ${left} ${releasesWord(left)} за ${daysLeft} ${daysWord(daysLeft)}.`
                : `Чтобы загрузка оставалась бесплатной, каждый месяц модерация должна принять не меньше ${view.minimum} ваших релизов. Осталось ${left} ${releasesWord(left)}, до конца месяца ${daysLeft} ${daysWord(daysLeft)}.`}
            {sendByText}
          </p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-semibold">
            <Link href="/dashboard/partner/calendar" className="text-[var(--ux-accent)] hover:underline">
              Календарь релизов →
            </Link>
          </div>
        </div>
        <div className="hidden h-1.5 w-28 shrink-0 self-center overflow-hidden rounded-full bg-white/[0.08] sm:block">
          <div
            className={cn("h-full rounded-full", planDone ? "bg-emerald-400" : view.warnedForPreviousMonth ? "bg-amber-400" : "bg-[var(--ux-accent)]")}
            style={{ width: `${paused ? 100 : Math.min(100, Math.round((view.acceptedThisMonth / view.minimum) * 100))}%` }}
          />
        </div>
      </div>

      {/* Streams: the same figures as «Аналитика». */}
      <section className={cardClass}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[13px] text-white/50">Прослушивания за 30 дней</p>
            <div className="mt-1 flex items-center gap-2.5">
              <span className="text-[30px] font-semibold leading-none tabular-nums text-white">{numberFormat.format(view.totals.streams30d)}</span>
              {change != null ? (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[12px] font-semibold tabular-nums",
                    change >= 0 ? "bg-white/[0.05] text-emerald-200" : "bg-white/[0.05] text-rose-200"
                  )}
                >
                  {change >= 0 ? "+" : "−"}
                  {Math.abs(Math.round(change))}%
                </span>
              ) : null}
            </div>
          </div>
          <Link
            href="/dashboard/statistics"
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-[13.5px] font-semibold text-white hover:border-white/25"
          >
            <BarChart3 className="h-4 w-4 text-[var(--ux-accent)]" />
            Открыть аналитику
          </Link>
        </div>
        <div className="mt-3">
          {view.daily.length > 1 ? (
            <StreamsChart daily={view.daily} />
          ) : (
            <p className="py-8 text-center text-[13px] text-white/45">Площадки ещё не прислали статистику за этот период.</p>
          )}
        </div>
      </section>

      {view.growth.rising.length || view.growth.falling.length ? (
        <section className={cardClass}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[17px] font-semibold text-white">Кто растёт</h2>
            <p className="text-[12.5px] text-white/45">последние 7 дней против 7 до них</p>
          </div>
          <div className={cn("mt-3 grid gap-5", view.growth.rising.length && view.growth.falling.length ? "md:grid-cols-2" : "")}>
            {view.growth.rising.length ? <GrowthList title="Растут" rows={view.growth.rising} tone="up" /> : null}
            {view.growth.falling.length ? <GrowthList title="Проседают" rows={view.growth.falling} tone="down" /> : null}
          </div>
        </section>
      ) : null}

      {pitchable.length || pitched ? (
        <section className={cardClass}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[17px] font-semibold text-white">В редакционные плейлисты</h2>
              <p className="mt-1 max-w-[620px] text-[13px] leading-relaxed text-white/50">
                Подайте релизы своих артистов от имени {partner.brandName}: редакции площадок получают заявку от лейбла, а не от каждого артиста по отдельности. Подавать нужно не позже чем за 13 дней до выхода.
              </p>
            </div>
            <Link
              href="/dashboard/promo"
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-[13.5px] font-semibold text-white hover:border-white/25"
            >
              <ListMusic className="h-4 w-4 text-[var(--ux-accent)]" />
              Все заявки{pitched ? ` · ${pitched}` : ""}
            </Link>
          </div>
          {pitchable.length ? (
            <ul className="mt-4 grid gap-1">
              {pitchable.slice(0, 5).map((release) => {
                const deadline = new Date(`${release.pitchingDeadline}T00:00:00Z`);
                const daysLeftToPitch = Math.round((deadline.getTime() - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / 86_400_000);
                return (
                  <li key={release.id} className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors duration-150 hover:bg-white/[0.04]">
                    <PartnerCoverImage url={release.coverUrl} className="h-11 w-11 shrink-0 rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-semibold text-white">{release.title}</p>
                      <p className="truncate text-[12.5px] text-white/50">
                        {release.artist} · подать до {deadline.getUTCDate()} {MONTHS_GENITIVE[deadline.getUTCMonth()]}
                        {daysLeftToPitch <= 3 ? <span className="text-amber-200"> · {daysLeftToPitch <= 0 ? "последний день" : `осталось ${daysLeftToPitch} ${daysWord(daysLeftToPitch)}`}</span> : null}
                      </p>
                    </div>
                    <Link
                      href={`/dashboard/promo?release=${encodeURIComponent(release.id)}`}
                      className="inline-flex h-9 shrink-0 items-center rounded-xl bg-[var(--ux-accent)] px-3.5 text-[13px] font-semibold text-white transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97]"
                    >
                      Подать
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 text-[13px] text-white/45">Сейчас нечего подавать: у вышедших релизов срок прошёл, новые появятся здесь после модерации.</p>
          )}
        </section>
      ) : null}

      <PartnerCabinetPanels
        artists={view.artists}
        releases={view.releases}
        totals={{
          artists: view.totals.artists,
          releases: view.totals.releases,
          live: view.totals.live,
          onModeration: view.totals.onModeration,
          changes: view.totals.changes,
          income: view.totals.income
        }}
      />

      <section className={cardClass}>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[17px] font-semibold text-white">Топ релизов</h2>
          <p className="text-[12.5px] text-white/45">за 30 дней</p>
        </div>
        {view.topReleases.length === 0 ? (
          <div className="mt-6 flex flex-col items-center gap-2 py-6 text-center">
            <Headphones className="h-7 w-7 text-white/25" />
            <p className="max-w-[280px] text-[13px] text-white/50">Топ появится, когда площадки пришлют статистику по вышедшим релизам.</p>
          </div>
        ) : (
          <ol className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {view.topReleases.slice(0, 5).map((release, index) => (
              <li key={release.id}>
                <Link href={`/dashboard/releases/${release.id}`} className="group block rounded-2xl p-2 transition hover:bg-white/[0.04]">
                  <div className="relative">
                    <PartnerCoverImage url={release.coverUrl} className="aspect-square h-auto w-full rounded-xl" />
                    <span className="absolute left-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-[12px] font-semibold text-white">
                      {index + 1}
                    </span>
                  </div>
                  <p className="mt-2 truncate text-[14px] font-semibold text-white">{release.title}</p>
                  <p className="truncate text-[12px] text-white/45">{release.artist}</p>
                  <p className="mt-1 text-[12.5px] tabular-nums text-white/70">
                    {numberFormat.format(release.streams30d)} прослуш. · {formatRubCurrency(release.income)}
                  </p>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>
    </DashboardShell>
  );
}

import { ArrowRight, FolderKanban, Inbox, Music2, Users } from "lucide-react";
import type { ComponentType } from "react";

import { PageSection } from "@/components/layout/dashboard-shell";
import type { readPartnerAnalytics } from "@/lib/partner-analytics";

const number = new Intl.NumberFormat("ru-RU");
const percent = new Intl.NumberFormat("ru-RU", { style: "percent", maximumFractionDigits: 1 });
const dayLabel = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
type Report = Awaited<ReturnType<typeof readPartnerAnalytics>>;
type Step = { label: string; value: number; icon: ComponentType<{ className?: string }>; hint?: string };

function formatDay(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? day : dayLabel.format(date);
}

function rate(value: number, base: number) {
  return base > 0 && value <= base ? percent.format(value / base) : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Fills days without views with zeros so the chart keeps a steady time axis. */
function fillDays(rows: Report["daily"], period: string) {
  const byDay = new Map(rows.map(({ day, views }) => [day, views]));
  const today = Date.parse(`${isoDay(Date.now() + 3 * 60 * 60 * 1000)}T00:00:00Z`);
  const span = Number(period);
  const first = Number.isFinite(span) && span > 0
    ? today - (span - 1) * DAY_MS
    : rows.length ? Date.parse(`${rows[0].day}T00:00:00Z`) : today;
  const start = Math.max(first, today - 89 * DAY_MS);
  const days: Report["daily"] = [];
  for (let time = start; time <= today; time += DAY_MS) {
    const day = isoDay(time);
    days.push({ day, views: byDay.get(day) ?? 0 });
  }
  return days;
}

function Funnel({ steps }: { steps: Step[] }) {
  return (
    <ol className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {steps.map(({ label, value, icon: Icon, hint }, index) => {
        const conversion = index > 0 ? rate(value, steps[index - 1].value) : null;
        return (
          <li
            key={label}
            className={
              index === 0
                ? "relative overflow-hidden rounded-3xl bg-[linear-gradient(135deg,color-mix(in_srgb,var(--ux-accent)_55%,transparent),color-mix(in_srgb,var(--ux-accent)_18%,transparent))] p-4 sm:p-5"
                : "ux-surface-soft relative rounded-3xl p-4 sm:p-5"
            }
          >
            <div className="flex items-center justify-between gap-3">
              <span className="grid size-9 place-items-center rounded-xl bg-white/10 text-white">
                <Icon className="size-4" />
              </span>
              {conversion ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] px-2.5 py-1 text-xs font-semibold text-white/75" title="Доля от предыдущего шага">
                  <ArrowRight className="size-3" />
                  {conversion}
                </span>
              ) : null}
            </div>
            <p className="mt-3 text-2xl font-semibold sm:mt-4 sm:text-3xl tabular-nums text-white">{number.format(value)}</p>
            <p className="mt-1 text-sm font-medium text-white/80">{label}</p>
            {hint ? <p className="mt-0.5 hidden text-xs text-white/50 sm:block">{hint}</p> : null}
          </li>
        );
      })}
    </ol>
  );
}

function ViewsChart({ days, total }: { days: Report["daily"]; total: number }) {
  const max = Math.max(1, ...days.map(({ views }) => views));
  const best = days.reduce<Report["daily"][number] | null>((top, row) => (!top || row.views > top.views ? row : top), null);
  return (
    <PageSection className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Просмотры по дням</h2>
          <p className="text-sm text-white/55">Витрина и страницы услуг</p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-semibold tabular-nums text-white">{number.format(total)}</p>
          {best && best.views > 0 ? (
            <p className="text-xs text-white/50">Лучший день: {formatDay(best.day)} · {number.format(best.views)}</p>
          ) : null}
        </div>
      </div>
      {total > 0 ? (
        <>
          <div className="relative">
            <div aria-hidden className="pointer-events-none absolute inset-0 flex flex-col justify-between">
              {[0, 1, 2].map((line) => <span key={line} className="border-t border-dashed border-white/[0.07]" />)}
            </div>
            <div className="relative flex h-40 items-end gap-[3px]" role="img" aria-label={`Просмотры за ${days.length} дн.: всего ${number.format(total)}`}>
              {days.map(({ day, views }) => (
                <div key={day} className="group relative flex h-full min-w-0 flex-1 items-end">
                  <div
                    className="w-full rounded-t-md bg-gradient-to-t from-[color-mix(in_srgb,var(--ux-accent)_55%,transparent)] to-[var(--ux-accent)] opacity-80 transition-opacity group-hover:opacity-100"
                    style={{ height: views ? `${Math.max(4, (100 * views) / max)}%` : "2px" }}
                  />
                  <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-black/85 px-2 py-1 text-xs text-white shadow-lg group-hover:block">
                    {formatDay(day)} · {number.format(views)}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-between text-xs text-white/45">
            <span>{formatDay(days[0].day)}</span>
            <span>{formatDay(days[days.length - 1].day)}</span>
          </div>
        </>
      ) : (
        <div className="grid h-40 place-items-center rounded-2xl border border-dashed border-white/10 text-sm text-white/55">
          За этот период просмотров пока нет
        </div>
      )}
    </PageSection>
  );
}

function RankedList({ title, empty, rows }: { title: string; empty: string; rows: { label: string; views: number }[] }) {
  const max = Math.max(1, ...rows.map(({ views }) => views));
  return (
    <PageSection className="space-y-4">
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map(({ label, views }, index) => (
            <li key={`${label}:${index}`} className="space-y-1.5">
              <div className="flex items-center justify-between gap-4 text-sm">
                <span className="min-w-0 truncate text-white/85">{label}</span>
                <span className="shrink-0 tabular-nums text-white/60">{number.format(views)}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                <div className="h-full rounded-full bg-[var(--ux-accent)]" style={{ width: `${(100 * views) / max}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-white/55">{empty}</p>}
    </PageSection>
  );
}

export function PartnerAnalyticsReport({ report, period }: { report: Report; period: string }) {
  const requestsEnabled = process.env.PARTNER_REQUESTS_ENABLED === "true";
  const steps: Step[] = [
    { label: "Посетители", value: report.uniqueVisitors, icon: Users, hint: "Уникальные люди на витрине" },
    ...(requestsEnabled ? [{ label: "Заявки", value: report.confirmedRequests, icon: Inbox, hint: "С подтверждённой почтой" }] : []),
    ...(report.projects ? [{ label: "Проекты", value: report.projects.createdProjects, icon: FolderKanban, hint: `Завершено: ${number.format(report.projects.completedProjects)}` }] : []),
    { label: "Релизы", value: report.projects?.projectReleases ?? report.issuedReleases, icon: Music2, hint: report.projects ? "Вышли из проектов" : "Выпущено вами" }
  ];
  const details = [
    { label: "Просмотры витрины", value: report.showcaseViews },
    { label: "Просмотры услуг", value: report.serviceViews },
    { label: "Регистрации по ссылке", value: report.registeredUsers },
    { label: "Услуг опубликовано", value: report.publishedServices },
    ...(report.projects ? [{ label: "Черновики релизов из проектов", value: report.projects.projectDrafts }] : []),
    { label: "Ваши выпущенные релизы", value: report.issuedReleases }
  ];
  const days = fillDays(report.daily, period);
  const totalViews = days.reduce((sum, { views }) => sum + views, 0);

  return (
    <>
      <Funnel steps={steps} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <ViewsChart days={days} total={totalViews} />
        <PageSection className="space-y-1">
          <h2 className="mb-2 text-lg font-semibold text-white">Подробнее</h2>
          <dl className="divide-y divide-white/[0.07]">
            {details.map(({ label, value }) => (
              <div key={label} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                <dt className="text-white/65">{label}</dt>
                <dd className="font-semibold tabular-nums text-white">{number.format(value)}</dd>
              </div>
            ))}
          </dl>
        </PageSection>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <RankedList
          title="Популярные услуги"
          empty="Пока никто не открывал страницы услуг."
          rows={report.popularServices.map(({ title, views }) => ({ label: title, views }))}
        />
        <RankedList
          title="Откуда приходят"
          empty="Источники появятся, когда по ссылке перейдут из соцсетей или с других сайтов."
          rows={report.sources.map(({ host, views }) => ({ label: host, views }))}
        />
      </div>
    </>
  );
}

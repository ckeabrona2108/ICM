import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { CalendarClock, ChevronLeft, ChevronRight, Hourglass } from "lucide-react";

import { PartnerCoverImage } from "@/components/dashboard/partner-cover-image";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount, shiftMonth } from "@/lib/partner-account";
import {
  type CalendarRelease,
  type CalendarReleaseStatus,
  loadPartnerCalendar,
  normalizeCalendarMonth,
  queueLine,
  relativeDayLabel
} from "@/lib/partner-release-plan";
import { prisma } from "@/lib/prisma";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const MONTHS_IN = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"];
const WEEKDAYS = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];

const STATUS: Record<CalendarReleaseStatus, { label: string; dot: string; chip: string }> = {
  approved: { label: "Принят", dot: "bg-emerald-400", chip: "bg-emerald-400/10 text-emerald-300" },
  moderation: { label: "На модерации", dot: "bg-sky-400", chip: "bg-sky-400/10 text-sky-300" },
  verification: { label: "Проверка договора", dot: "bg-violet-400", chip: "bg-violet-400/10 text-violet-200" },
  changes: { label: "Нужны правки", dot: "bg-amber-400", chip: "bg-amber-400/10 text-amber-200" },
  draft: { label: "Черновик", dot: "bg-white/40", chip: "bg-white/[0.07] text-white/60" }
};

const FIT = {
  ok: { label: "успеете", className: "bg-emerald-400/70" },
  tight: { label: "впритык", className: "bg-amber-400/80" },
  late: { label: "поздно", className: "bg-rose-400/70" }
} as const;

const cardClass = "rounded-[24px] border border-white/[0.07] bg-white/[0.03] p-5 sm:p-6";

function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function ReleaseLine({ release, now }: { release: CalendarRelease; now: Date }) {
  const status = STATUS[release.status];
  return (
    <Link href={`/dashboard/releases/${release.id}`} className="flex items-center gap-3 rounded-2xl px-2 py-2 transition hover:bg-white/[0.04]">
      <PartnerCoverImage url={release.coverUrl} className="h-11 w-11 shrink-0 rounded-xl" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold text-white">{release.title}</span>
        <span className="block truncate text-[12px] text-white/45">
          {release.artist} · выход {relativeDayLabel(release.date, now)}
        </span>
        {release.queue ? <span className="mt-0.5 block text-[12px] leading-snug text-[var(--ux-accent)]">{queueLine(release.queue, now)}</span> : null}
      </span>
      <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold", status.chip)}>{status.label}</span>
    </Link>
  );
}

/** The label's month on a calendar, the moderation queue and what is left for the plan. */
export default async function PartnerCalendarPage({ searchParams }: { searchParams?: { month?: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  const now = new Date();
  const month = normalizeCalendarMonth(searchParams?.month, now);
  const view = await loadPartnerCalendar(prisma, partner, month, now);
  const [year, monthIndex] = month.split("-").map(Number);
  const planName = MONTHS_IN[Number(view.planMonth.slice(5, 7)) - 1];
  const done = view.paused || view.accepted >= view.minimum;
  const firstWeekday = (new Date(Date.UTC(year, monthIndex - 1, 1)).getUTCDay() + 6) % 7;
  const today = new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const byDay = new Map<string, CalendarRelease[]>();
  for (const release of view.releases) byDay.set(release.date, [...(byDay.get(release.date) ?? []), release]);
  const progress = view.paused ? 100 : Math.min(100, Math.round((view.accepted / view.minimum) * 100));
  const waitingShare = view.paused ? 0 : Math.min(100 - progress, Math.round((view.onModeration / view.minimum) * 100));

  let advice: string;
  if (view.paused) advice = `В ${planName} план не действует — каникулы. Релизы можно отправлять как обычно.`;
  else if (view.accepted >= view.minimum) advice = "План месяца выполнен. Всё, что примут дальше, — сверх плана.";
  else if (view.stillNeeded === 0) advice = `Хватает релизов на модерации: когда их примут, план будет выполнен.`;
  else if (view.deadline.passed || !view.deadline.sendBy)
    advice = `Модерация уже не успеет принять новые релизы в ${planName}. Отправленные сейчас пойдут в план следующего месяца.`;
  else
    advice = `Нужно отправить ещё ${view.stillNeeded} ${plural(view.stillNeeded, "релиз", "релиза", "релизов")} до ${relativeDayLabel(view.deadline.sendBy, now)}, 18:00 — осталось ${view.deadline.workingDaysLeft} ${plural(view.deadline.workingDaysLeft, "рабочий день", "рабочих дня", "рабочих дней")} модерации.`;

  return (
    <DashboardShell>
      <PageHeader title="Календарь релизов" description="План выхода на месяц, очередь модерации и сроки, к которым нужно успеть отправить релизы." />

      <section className={cn(cardClass, "relative z-10")}>
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
          <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full opacity-40 blur-3xl" style={{ background: "var(--ux-accent)" }} />
        </div>
        <div className="relative flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-white/45">План на {MONTHS[Number(view.planMonth.slice(5, 7)) - 1].toLowerCase()}</p>
            <p className="mt-1 text-[34px] font-semibold leading-none text-white sm:text-[40px]">
              {view.paused ? "Каникулы" : (
                <>
                  {view.accepted}
                  <span className="text-white/35"> / {view.minimum}</span>
                  <span className="ml-2 text-[16px] font-medium text-white/55">{plural(view.accepted, "принят", "принято", "принято")}</span>
                </>
              )}
            </p>
            <div className="mt-4 flex h-2.5 max-w-[520px] overflow-hidden rounded-full bg-white/[0.08]">
              <div className={cn("h-full", done ? "bg-emerald-400" : "bg-[var(--ux-accent)]")} style={{ width: `${progress}%` }} />
              {waitingShare > 0 ? <div className="h-full bg-sky-400/50" style={{ width: `${waitingShare}%` }} /> : null}
            </div>
            <p className="mt-3 max-w-[620px] text-[14px] leading-relaxed text-white/70">{advice}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-[12.5px] font-semibold">
              <span className="rounded-full bg-sky-400/10 px-3 py-1 text-sky-300">На модерации: {view.onModeration}</span>
              {view.changes > 0 ? <span className="rounded-full bg-amber-400/10 px-3 py-1 text-amber-200">Нужны правки: {view.changes}</span> : null}
              {view.drafts > 0 ? <span className="rounded-full bg-white/[0.07] px-3 py-1 text-white/60">Черновики: {view.drafts}</span> : null}
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section className={cardClass}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[19px] font-semibold text-white">
              {MONTHS[monthIndex - 1]} {year}
            </h2>
            <div className="flex items-center gap-1">
              <Link
                href={`/dashboard/partner/calendar?month=${shiftMonth(month, -1)}`}
                aria-label="Предыдущий месяц"
                className="grid h-9 w-9 place-items-center rounded-xl text-white/60 hover:bg-white/[0.06] hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </Link>
              {month !== view.planMonth ? (
                <Link href="/dashboard/partner/calendar" className="rounded-xl px-3 py-1.5 text-[12.5px] font-semibold text-white/60 hover:bg-white/[0.06] hover:text-white">
                  Сегодня
                </Link>
              ) : null}
              <Link
                href={`/dashboard/partner/calendar?month=${shiftMonth(month, 1)}`}
                aria-label="Следующий месяц"
                className="grid h-9 w-9 place-items-center rounded-xl text-white/60 hover:bg-white/[0.06] hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-wide text-white/35 sm:gap-1.5">
            {WEEKDAYS.map((weekday) => (
              <span key={weekday}>{weekday}</span>
            ))}
          </div>
          <div className="mt-1.5 grid grid-cols-7 gap-1 sm:gap-1.5">
            {Array.from({ length: firstWeekday }, (_, index) => (
              <span key={`blank-${index}`} />
            ))}
            {view.days.map((day) => {
              const items = byDay.get(day.date) ?? [];
              const isToday = day.date === today;
              return (
                <div
                  key={day.date}
                  className={cn(
                    "relative flex min-h-[64px] flex-col rounded-xl border p-1 sm:min-h-[92px] sm:p-1.5",
                    isToday ? "border-[var(--ux-accent)]" : "border-white/[0.06]",
                    day.dayOff ? "bg-black/20" : "bg-white/[0.02]"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className={cn("text-[12px] font-semibold tabular-nums", isToday ? "text-white" : day.dayOff ? "text-white/30" : "text-white/65")}>
                      {Number(day.date.slice(8))}
                    </span>
                    {day.fit && items.length === 0 ? (
                      <span title={`Новый релиз на эту дату: ${FIT[day.fit].label}`} className={cn("h-1.5 w-1.5 rounded-full", FIT[day.fit].className)} />
                    ) : null}
                  </div>
                  <div className="mt-1 flex flex-1 flex-wrap content-start gap-1">
                    {items.slice(0, 3).map((item) => (
                      <Link key={item.id} href={`/dashboard/releases/${item.id}`} title={`${item.title} — ${item.artist} · ${STATUS[item.status].label}`} className="relative">
                        <PartnerCoverImage url={item.coverUrl} className="h-6 w-6 rounded-md sm:h-9 sm:w-9 sm:rounded-lg" />
                        <span className={cn("absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#11131c]", STATUS[item.status].dot)} />
                      </Link>
                    ))}
                    {items.length > 3 ? <span className="self-center text-[11px] font-semibold text-white/50">+{items.length - 3}</span> : null}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-[12px] text-white/50">
            {(["approved", "moderation", "changes", "draft"] as const).map((key) => (
              <span key={key} className="inline-flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-full", STATUS[key].dot)} />
                {STATUS[key].label}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              Новый релиз на дату:
              {(["ok", "tight", "late"] as const).map((key) => (
                <span key={key} className="inline-flex items-center gap-1">
                  <span className={cn("h-1.5 w-1.5 rounded-full", FIT[key].className)} />
                  {FIT[key].label}
                </span>
              ))}
            </span>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-white/40">
            Модерации нужно 1–2 рабочих дня, в выходные и праздники релизы не проверяются. Релизы партнёров идут в очереди первыми.
          </p>
        </section>

        <div className="space-y-5">
          <section className={cardClass}>
            <h2 className="flex items-center gap-2 text-[17px] font-semibold text-white">
              <Hourglass className="h-4.5 w-4.5 text-sky-300" />
              Очередь модерации
            </h2>
            {view.queue.length === 0 ? (
              <p className="mt-3 text-[13.5px] text-white/50">Сейчас на модерации ничего нет.</p>
            ) : (
              <div className="mt-2 space-y-0.5">
                {view.queue.map((release) => (
                  <ReleaseLine key={release.id} release={release} now={now} />
                ))}
              </div>
            )}
          </section>

          <section className={cardClass}>
            <h2 className="flex items-center gap-2 text-[17px] font-semibold text-white">
              <CalendarClock className="h-4.5 w-4.5 text-[var(--ux-accent)]" />
              Выходят в {MONTHS_IN[monthIndex - 1]}
            </h2>
            {view.releases.length === 0 ? (
              <p className="mt-3 text-[13.5px] text-white/50">На этот месяц релизов пока нет.</p>
            ) : (
              <div className="mt-2 space-y-0.5">
                {view.releases.map((release) => (
                  <ReleaseLine key={release.id} release={release} now={now} />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </DashboardShell>
  );
}

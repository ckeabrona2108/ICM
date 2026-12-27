import { Download } from "lucide-react";
import Link from "next/link";
import type * as React from "react";

import { ShipperSelect, UnmarkedReleases } from "@/components/admin/moderation-report-controls";
import { PAYMENT_TONES, PaymentBadge } from "@/components/admin/shipment-payment-badge";
import { requireStaffPage } from "@/lib/admin-page-guard";
import { listShippers, listUnmarkedReleases, loadModerationReport, MONTHS, moscowMonth, moscowYear, type ReportMonth } from "@/lib/moderation-report";
import { listModerationQueue } from "@/lib/moderation-report-queue";
import { prisma } from "@/lib/prisma";
import { plural } from "@/lib/release-delivery";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

function reportHref(year: number, month: number, person: string | null) {
  const query = new URLSearchParams({ year: String(year), month: String(month) });
  if (person) query.set("moderator", person);
  return `/admin/moderation-report?${query.toString()}`;
}

function DownloadLink({ year, month, person, children }: { year: number; month?: number; person: string | null; children: React.ReactNode }) {
  const query = new URLSearchParams({ year: String(year) });
  if (month) query.set("month", String(month));
  if (person) query.set("moderator", person);
  return (
    <a
      href={`/api/admin/moderation-report/download?${query.toString()}`}
      download
      className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/[0.14] bg-white/[0.05] px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-white/[0.1]"
    >
      <Download aria-hidden className="h-4 w-4" />
      {children}
    </a>
  );
}

function Choice({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-lg border px-3 py-2 text-[13px] font-medium transition-colors",
        active ? "border-[#7b61ff]/50 bg-[#7b61ff]/20 text-white" : "border-white/[0.1] text-white/65 hover:bg-white/[0.05] hover:text-white"
      )}
    >
      {children}
    </Link>
  );
}

export default async function ModerationReportPage({
  searchParams
}: {
  searchParams: { year?: string; month?: string; moderator?: string };
}) {
  const session = await requireStaffPage();
  const isAdmin = session.user.role === "ADMIN";
  const thisYear = moscowYear();
  const askedYear = Number(searchParams.year);
  const year = Number.isInteger(askedYear) && askedYear >= 2020 && askedYear <= thisYear ? askedYear : thisYear;
  const lastMonth = year === thisYear ? moscowMonth() : 12;
  const askedMonth = Number(searchParams.month);
  const month = Number.isInteger(askedMonth) && askedMonth >= 1 && askedMonth <= lastMonth ? askedMonth : lastMonth;
  // A moderator only ever sees their own releases, whatever the address says.
  const chosen = typeof searchParams.moderator === "string" && UUID.test(searchParams.moderator) ? searchParams.moderator : null;
  const person = isAdmin ? chosen : session.user.id;

  const report = await loadModerationReport(prisma, { moderatorId: person, year, withPeople: isAdmin });
  const [people, unmarked] = report && isAdmin ? await Promise.all([listShippers(prisma), listUnmarkedReleases(prisma, year, month)]) : [[], []];
  const queue = report && year === thisYear && month === moscowMonth() ? await listModerationQueue(prisma, person) : [];
  const current: ReportMonth | null = report?.months.find((item) => item.month === month) ?? null;
  const monthTitle = `${MONTHS[month - 1]} ${year}`;
  const linkPerson = isAdmin ? person : null;
  const years = report ? [...new Set([...report.years, ...(isAdmin ? [thisYear - 1] : []), year])].sort((a, b) => b - a) : [];

  return (
    <div className="pb-10">
      <h1 className="text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">{isAdmin ? "Отчёт модераторов" : "Отчёт"}</h1>
      <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/50 sm:text-[14px]">
        {isAdmin
          ? "Кто какие релизы отгрузил. Модератора можно поменять прямо в таблице."
          : "Релизы, которые вы отгрузили, по месяцам."}{" "}
        Время московское: когда релиз взяли в работу и когда отгрузили.
      </p>

      {!report ? (
        <p className="mt-6 text-[14px] text-amber-200">
          Таблица отчёта ещё не создана: примените миграцию 20261227190000_moderation_shipments.
        </p>
      ) : (
        <>
          {(isAdmin && report.people.length > 0) || years.length > 1 ? (
            <div className="mt-6 flex max-w-5xl flex-wrap justify-between gap-x-8 gap-y-3">
              {isAdmin && report.people.length > 0 ? (
                <nav aria-label="Модератор" className="flex flex-wrap gap-2">
                  <Choice href={reportHref(year, month, null)} active={!person}>
                    Все
                  </Choice>
                  {report.people.map((item) => (
                    <Choice key={item.id} href={reportHref(year, month, item.id)} active={person === item.id}>
                      {item.name}
                    </Choice>
                  ))}
                </nav>
              ) : null}
              {years.length > 1 ? (
                <nav aria-label="Год" className="flex flex-wrap gap-2">
                  {years.map((item) => (
                    <Choice key={item} href={reportHref(item, item === thisYear ? moscowMonth() : 12, linkPerson)} active={item === year}>
                      {item}
                    </Choice>
                  ))}
                </nav>
              ) : null}
            </div>
          ) : null}

          <nav aria-label="Месяц" className="mt-4 grid max-w-5xl grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {MONTHS.map((title, index) => {
              const number = index + 1;
              const count = report.months.find((item) => item.month === number)?.releases ?? 0;
              const body = (
                <>
                  <span className="block text-[13px] font-medium">{title}</span>
                  <span className={cn("mt-0.5 block text-[20px] font-semibold tabular-nums", count === 0 && "opacity-40")}>{count}</span>
                </>
              );
              const box = "block rounded-xl border px-3 py-2.5";
              return number > lastMonth ? (
                <span key={title} aria-hidden className={cn(box, "border-white/[0.05] text-white/25")}>
                  {body}
                </span>
              ) : (
                <Link
                  key={title}
                  href={reportHref(year, number, linkPerson)}
                  scroll={false}
                  aria-current={number === month ? "page" : undefined}
                  aria-label={`${title}: ${count} ${plural(count, "релиз", "релиза", "релизов")}`}
                  className={cn(
                    box,
                    "transition-colors",
                    number === month
                      ? "border-[#7b61ff]/60 bg-[#7b61ff]/20 text-white"
                      : "border-white/[0.1] bg-[#0d0f16] text-white/75 hover:border-white/20 hover:text-white"
                  )}
                >
                  {body}
                </Link>
              );
            })}
          </nav>

          {queue.length > 0 ? (
            <section className="mt-8 max-w-5xl">
              <h2 className="text-[18px] font-semibold text-white">
                {person ? "Сейчас в работе" : "Сейчас на модерации"}: {queue.length}
              </h2>
              <p className="mt-1 text-[13px] text-white/55">Засчитается модератору, когда он сам примет релиз, который взял в работу.</p>
              <div className="mt-4 overflow-hidden rounded-2xl border border-[#7b61ff]/30 bg-[#0d0f16]">
                <table className="block w-full text-left md:table md:table-fixed">
                  <thead className="hidden bg-white/[0.04] text-[12px] text-white/55 md:table-header-group">
                    <tr>
                      <th className="w-32 px-4 py-3 font-semibold">Пришёл</th>
                      <th className="px-4 py-3 font-semibold">Релиз</th>
                      <th className="px-4 py-3 font-semibold">Артист</th>
                      <th className="w-52 px-4 py-3 font-semibold">Как оплачен</th>
                      <th className="w-52 px-4 py-3 font-semibold">Кто взял в работу</th>
                    </tr>
                  </thead>
                  <tbody className="block divide-y divide-white/[0.06] md:table-row-group">
                    {queue.map((row) => (
                      <tr key={row.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-4 py-3.5 transition-colors hover:bg-white/[0.02] md:table-row md:p-0">
                        <td className="row-span-4 text-[13px] leading-5 tabular-nums text-white/60 md:table-cell md:px-4 md:py-3">{row.sentAt ?? "—"}</td>
                        <td className="break-words text-[14px] font-medium leading-5 md:table-cell md:px-4 md:py-3">
                          <Link href={`/admin/releases/${row.id}`} className="text-white hover:text-indigo-300">
                            {row.title}
                          </Link>
                        </td>
                        <td className="break-words text-[13px] leading-5 text-white/65 md:table-cell md:px-4 md:py-3">{row.artist ?? "—"}</td>
                        <td className="min-w-0 md:table-cell md:px-4 md:py-3">
                          <PaymentBadge group={row.group} label={row.payment} />
                        </td>
                        <td className="break-words text-[13px] leading-5 md:table-cell md:px-4 md:py-3">
                          {row.taken ? (
                            <>
                              <span className="block font-semibold text-white">{row.taken.by}</span>
                              <span className="block text-[12px] tabular-nums text-white/50">с {row.taken.at}</span>
                            </>
                          ) : (
                            <span className="text-amber-200">Пока никто не взял</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          <section className="mt-8 max-w-5xl">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
              <h2 className="text-[18px] font-semibold text-white">
                {monthTitle}: {current?.releases ?? 0} {plural(current?.releases ?? 0, "релиз", "релиза", "релизов")}
              </h2>
              {current ? (
                <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-white/70">
                  {current.totals.map((item) => (
                    <li key={item.group} className="flex items-center gap-2">
                      <span aria-hidden className={cn("h-2 w-2 rounded-full", PAYMENT_TONES[item.group].dot)} />
                      {item.label}: <span className="font-semibold tabular-nums text-white">{item.count}</span>
                    </li>
                  ))}
                  {current.edits > 0 ? <li className="text-white/50">Правки, не в счёт: {current.edits}</li> : null}
                </ul>
              ) : null}
            </div>

            {report.months.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {current ? (
                  <DownloadLink year={year} month={month} person={linkPerson}>
                    Скачать {MONTHS[month - 1]!.toLowerCase()}
                  </DownloadLink>
                ) : null}
                <DownloadLink year={year} person={linkPerson}>
                  Скачать {year} год
                </DownloadLink>
              </div>
            ) : null}

            {!current ? (
              <p className="mt-4 rounded-2xl border border-white/[0.08] bg-[#0d0f16] px-5 py-6 text-[14px] text-white/55">
                {isAdmin ? "За этот месяц пока никто не отмечен." : "За этот месяц отгруженных релизов нет."}
              </p>
            ) : (
              <div className="mt-4 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0d0f16]">
                <table className="block w-full text-left md:table md:table-fixed">
                  <thead className="hidden bg-white/[0.04] text-[12px] text-white/55 md:table-header-group">
                    <tr>
                      <th className="w-14 px-4 py-3 font-semibold">№</th>
                      <th className="w-32 px-4 py-3 font-semibold">День и время</th>
                      <th className="px-4 py-3 font-semibold">Релиз</th>
                      <th className="px-4 py-3 font-semibold">Артист</th>
                      <th className="w-52 px-4 py-3 font-semibold">Как оплачен</th>
                      {isAdmin ? <th className="w-52 px-4 py-3 font-semibold">Кто отгрузил</th> : null}
                    </tr>
                  </thead>
                  <tbody className="block divide-y divide-white/[0.06] md:table-row-group">
                    {current.rows.map((row, index) => (
                      <tr key={row.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-4 py-3.5 transition-colors hover:bg-white/[0.02] md:table-row md:p-0">
                        <td className="hidden px-4 py-3 text-[13px] tabular-nums text-white/40 md:table-cell">{row.isEdit ? "" : current.rows.slice(index).filter((item) => !item.isEdit).length}</td>
                        <td className="row-span-4 text-[13px] leading-5 tabular-nums text-white/60 md:table-cell md:px-4 md:py-3">
                          <span className="block text-white/80">
                            {row.date}, {row.weekday}
                          </span>
                          <span className="block text-[12px] text-white/50">
                            {row.from ? `${row.from} – ` : ""}
                            {row.to}
                          </span>
                        </td>
                        <td className="break-words text-[14px] font-medium leading-5 md:table-cell md:px-4 md:py-3">
                          {report.openable.has(row.releaseId) ? (
                            <Link href={`/admin/releases/${row.releaseId}`} className="text-white hover:text-indigo-300">
                              {row.title}
                            </Link>
                          ) : (
                            <span className="text-white/60">{row.title} (удалён)</span>
                          )}
                        </td>
                        <td className="break-words text-[13px] leading-5 text-white/65 md:table-cell md:px-4 md:py-3">{row.artist ?? "—"}</td>
                        <td className="min-w-0 md:table-cell md:px-4 md:py-3">
                          <PaymentBadge group={row.group} label={row.payment} />
                        </td>
                        {isAdmin ? (
                          <td className="min-w-0 md:table-cell md:px-4 md:py-2">
                            <ShipperSelect
                              people={people}
                              current={{ id: row.moderatorId, name: row.moderator }}
                              shipmentId={row.id}
                              label={`Кто отгрузил «${row.title}»`}
                            />
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {unmarked.length > 0 ? <UnmarkedReleases key={`${year}-${month}`} releases={unmarked} people={people} monthTitle={monthTitle} /> : null}
        </>
      )}
    </div>
  );
}

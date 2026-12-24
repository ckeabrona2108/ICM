"use client";

import * as React from "react";
import { Loader2, Mail, Pause, RotateCw } from "lucide-react";

import { formatRubCurrency } from "@/lib/currency-format";
import type { ImportMailingView, ImportMailStatus } from "@/lib/finance-import-mailing";
import { cn } from "@/lib/utils";

const timeFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" });

const MAIL_LABEL: Record<ImportMailStatus, string> = {
  sent: "Письмо с актом ушло",
  no_email: "Без письма",
  failed: "Письмо не ушло",
  skipped: "Пропущен"
};
const MAIL_TONE: Record<ImportMailStatus, string> = {
  sent: "bg-emerald-400/12 text-emerald-200",
  no_email: "bg-white/[0.06] text-white/60",
  failed: "bg-rose-400/12 text-rose-200",
  skipped: "bg-white/[0.06] text-white/50"
};

/**
 * The artists of an applied finance import: what each report brings, what it withholds for our
 * expenses, and whether the report with its act has been mailed. The mailing runs on the server.
 */
export function FinanceImportMailingPanel({ importId }: { importId: string }) {
  const [view, setView] = React.useState<ImportMailingView | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [filter, setFilter] = React.useState<"all" | "waiting" | "sent" | "problems">("all");

  const load = React.useCallback(async () => {
    const response = await fetch(`/api/admin/catalog-sync/imports/finance/${importId}/mailing`, { cache: "no-store" });
    const payload = (await response.json().catch(() => null)) as (ImportMailingView & { error?: string }) | null;
    if (response.ok && payload) {
      setView(payload);
      setError(null);
    } else setError(payload?.error ?? "Не удалось загрузить рассылку.");
  }, [importId]);

  React.useEffect(() => {
    void load();
  }, [load]);
  // While letters go out, the list refreshes itself.
  React.useEffect(() => {
    if (!view?.running) return;
    const timer = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(timer);
  }, [load, view?.running]);

  const act = async (action: "start" | "retry" | "stop") => {
    if (action === "start" && view && !window.confirm(`Разослать отчёты с актами ${view.totals.waiting} артистам? Уведомление в кабинете и мессенджерах придёт сразу, письма уйдут в фоне, примерно 50 в час.`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/catalog-sync/imports/finance/${importId}/mailing`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action })
      });
      const payload = (await response.json().catch(() => null)) as (ImportMailingView & { error?: string }) | null;
      if (!response.ok || !payload) throw new Error(payload?.error ?? "Не получилось.");
      setView(payload);
      setError(null);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Не получилось.");
    } finally {
      setBusy(false);
    }
  };

  if (!view) {
    return (
      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 text-[13px] text-white/55">
        {error ?? "Загружаем рассылку…"}
      </section>
    );
  }
  if (view.importStatus !== "CONFIRMED") return null;

  const { totals } = view;
  const rows = view.rows.filter((row) => {
    if (filter === "waiting") return !row.mail;
    if (filter === "sent") return row.mail?.status === "sent";
    if (filter === "problems") return row.mail?.status === "failed" || row.mail?.status === "no_email" || row.mail?.status === "skipped";
    return true;
  });
  const notStarted = !view.startedAt;

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-[640px]">
          <h3 className="text-[16px] font-semibold text-white">Отчёты артистам</h3>
          <p className="mt-1 text-[13px] leading-relaxed text-white/58">
            Каждому артисту этой загрузки: уведомление в кабинете и мессенджерах и письмо с актом PDF. Письма идут в фоне, примерно 50 в час — лимит почты 100 в час на весь сайт. Тем, кому уже ушло, повторно не отправится.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {view.running ? (
            <button type="button" disabled={busy} onClick={() => void act("stop")} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.14] px-3.5 text-[13px] font-semibold text-white/85 hover:bg-white/[0.06]">
              <Pause className="h-4 w-4" /> Приостановить
            </button>
          ) : totals.waiting > 0 ? (
            <button type="button" disabled={busy} onClick={() => void act("start")} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-3.5 text-[13px] font-semibold text-[#11131b] hover:brightness-95 disabled:opacity-60">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              {notStarted ? `Разослать ${totals.waiting} артистам` : `Продолжить · осталось ${totals.waiting}`}
            </button>
          ) : null}
          {!view.running && totals.failed > 0 ? (
            <button type="button" disabled={busy} onClick={() => void act("retry")} className="inline-flex h-10 items-center gap-2 rounded-xl border border-rose-300/30 px-3.5 text-[13px] font-semibold text-rose-100 hover:bg-rose-400/10">
              <RotateCw className="h-4 w-4" /> Повторить неотправленные · {totals.failed}
            </button>
          ) : null}
        </div>
      </div>
      {error ? <p className="mt-2 text-[13px] text-rose-300">{error}</p> : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Отчётов", String(totals.reports)],
          ["Начислено артистам", formatRubCurrency(totals.amount)],
          ["Удержим в счёт расходов", formatRubCurrency(totals.withheld)],
          ["К выплате артистам", formatRubCurrency(totals.payable)]
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-white/[0.08] bg-black/20 px-3.5 py-2.5">
            <p className="text-[11.5px] text-white/45">{label}</p>
            <p className="mt-0.5 text-[16px] font-semibold text-white tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      <p className="mt-3 text-[13px] text-white/60">
        {notStarted
          ? "Рассылка ещё не запускалась: артисты видят отчёты в кабинете, но уведомлений и писем не получали."
          : `Ушло писем: ${totals.sent} · без письма: ${totals.noEmail} · не ушло: ${totals.failed} · пропущено: ${totals.skipped} · осталось: ${totals.waiting}.`}
        {view.running && view.etaAt ? ` Закончим примерно ${timeFormat.format(new Date(view.etaAt))} (МСК).` : ""}
        {view.stopped ? " Рассылка приостановлена." : ""}
        {view.finishedAt ? ` Закончена ${timeFormat.format(new Date(view.finishedAt))}.` : ""}
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {([
          ["all", `Все ${totals.reports}`],
          ["waiting", `Ждут ${view.rows.filter((row) => !row.mail).length}`],
          ["sent", `Ушло ${totals.sent}`],
          ["problems", `Без письма / ошибки ${totals.noEmail + totals.failed + totals.skipped}`]
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={cn("h-8 rounded-full px-3 text-[12.5px] font-semibold", filter === id ? "bg-white text-[#11131b]" : "bg-white/[0.05] text-white/65 hover:bg-white/[0.09]")}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-3 max-h-[520px] overflow-auto rounded-xl border border-white/[0.06]">
        <table className="w-full min-w-[760px] text-left text-[13px]">
          <thead className="sticky top-0 bg-[#15161d] text-[11.5px] uppercase tracking-[0.08em] text-white/45">
            <tr>
              <th className="px-3 py-2 font-semibold">Артист</th>
              <th className="px-3 py-2 font-semibold">Квартал</th>
              <th className="px-3 py-2 text-right font-semibold">Начислено</th>
              <th className="px-3 py-2 text-right font-semibold">Удержим</th>
              <th className="px-3 py-2 text-right font-semibold">К выплате</th>
              <th className="px-3 py-2 font-semibold">Отчёт</th>
              <th className="px-3 py-2 font-semibold">Рассылка</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.reportId} className="border-t border-white/[0.05] text-white/80">
                <td className="px-3 py-2">
                  {row.userId ? (
                    <a href={`/admin/users/${row.userId}`} className="font-semibold text-white hover:underline">
                      {row.name || "Без имени"}
                    </a>
                  ) : (
                    <span className="text-white/45">—</span>
                  )}
                  <div className="text-[11.5px] text-white/40">{row.email ?? "нет почты"}</div>
                </td>
                <td className="whitespace-nowrap px-3 py-2">{row.quarterLabel}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatRubCurrency(row.amount)}</td>
                <td className={cn("whitespace-nowrap px-3 py-2 text-right tabular-nums", row.withheld > 0 ? "text-amber-200" : "text-white/40")}>{row.withheld > 0 ? `− ${formatRubCurrency(row.withheld)}` : "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-white">{formatRubCurrency(row.payable)}</td>
                <td className="px-3 py-2 text-[12px]">{row.reportStatus === "agreed" ? "Согласован" : row.reportStatus === "missing" ? "Удалён" : "Ждёт согласования"}</td>
                <td className="px-3 py-2">
                  {row.mail ? (
                    <span title={row.mail.note} className={cn("rounded-full px-2 py-0.5 text-[11.5px] font-semibold", MAIL_TONE[row.mail.status])}>
                      {MAIL_LABEL[row.mail.status]}
                    </span>
                  ) : (
                    <span className="text-[12px] text-white/40">ещё нет</span>
                  )}
                  {row.mail ? <div className="mt-0.5 text-[11px] text-white/40">{timeFormat.format(new Date(row.mail.at))}{row.mail.note ? ` · ${row.mail.note}` : ""}</div> : null}
                </td>
                <td className="px-3 py-2 text-right">
                  {row.userId && row.reportStatus !== "missing" ? (
                    <a href={`/api/admin/users/${row.userId}/reports/${row.reportId}/act`} target="_blank" rel="noreferrer" className="rounded-md border border-white/[0.12] px-2 py-1 text-[12px] text-white/80 hover:bg-white/[0.06]">
                      Акт PDF
                    </a>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

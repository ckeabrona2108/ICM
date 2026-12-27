"use client";

import * as React from "react";
import { ArrowRight, Download } from "lucide-react";

import { FinanceImportMailingPanel } from "@/components/admin/finance-import-mailing-panel";
import { buildFinanceImportOverview } from "@/lib/finance-import-overview";
import { cn } from "@/lib/utils";

import { ArtistsStep, CheckStep, FileStep, MatchStep, type ArtistShare, type DoubtfulRow } from "./finance-steps";
import { card, count, field, isRounding, money, plain, plural, primary, Stepper, toNumber, type ImportItem, type ImportRow, type Step } from "./shared";

export type FinanceApply = { allocations: Array<{ rowId: string; netAmount: number }>; reportQuarter: number; reportYear: number };
type StepKey = "file" | "match" | "check" | "artists" | "pay";

const PAID = new Set(["MATCH", "UPDATE", "NEEDS_REVIEW"]);
const round = (value: number) => Number(value.toFixed(2));

function typedAmount(value: string | undefined): number | null {
  const clean = value?.trim().replace(/\s+/g, "").replace(",", ".");
  if (!clean) return null;
  const parsed = Number(clean);
  return Number.isFinite(parsed) ? parsed : null;
}

function startPeriod(item: ImportItem) {
  if (item.reportQuarter && item.reportYear) return { quarter: item.reportQuarter, year: item.reportYear };
  const date = new Date(item.created_at);
  return { quarter: Math.floor(date.getUTCMonth() / 3) + 1, year: date.getUTCFullYear() };
}

export function FinanceReportView({ item, busy, confirming, onConfirm, onApply, onRollback }: {
  item: ImportItem;
  busy: "apply" | "rollback" | null;
  confirming: string | null;
  onConfirm: (rowId: string) => void;
  onApply: (params: FinanceApply) => void;
  onRollback: (params: { reportQuarter: number; reportYear: number }) => void;
}) {
  const paid = item.status === "CONFIRMED";
  const [step, setStep] = React.useState<StepKey>(paid ? "pay" : "file");
  const [edits, setEdits] = React.useState<Record<string, string>>({});
  const [period, setPeriod] = React.useState(() => startPeriod(item));
  const top = React.useRef<HTMLDivElement>(null);

  const rows = React.useMemo(() => item.rows ?? [], [item.rows]);
  const meta = item.summary?.fileMeta ?? null;
  const overview = React.useMemo(() => buildFinanceImportOverview({ rows, fileMeta: meta, detectedColumns: item.auto_detected_map }), [rows, meta, item.auto_detected_map]);

  const shareOf = React.useCallback(
    (row: ImportRow) => {
      const gross = toNumber(row.gross_amount);
      const net = typedAmount(edits[row.id]) ?? toNumber(row.net_amount);
      return { gross, net: round(Math.min(gross, Math.max(0, net))) };
    },
    [edits]
  );

  const artists = React.useMemo(() => {
    const byUser = new Map<string, ArtistShare & { titles: Set<string> }>();
    for (const row of rows) {
      if (!row.user?.id || !PAID.has(row.action)) continue;
      const share = shareOf(row);
      const artist = byUser.get(row.user.id) ?? { userId: row.user.id, name: row.user.name?.trim() ?? "", email: row.user.email?.trim() ?? "", rows: [], releases: 0, gross: 0, net: 0, titles: new Set<string>() };
      artist.rows.push(row);
      artist.gross = round(artist.gross + share.gross);
      artist.net = round(artist.net + share.net);
      artist.titles.add(row.matched_release_id ?? row.id);
      artist.releases = artist.titles.size;
      byUser.set(row.user.id, artist);
    }
    return [...byUser.values()].sort((left, right) => right.net - left.net);
  }, [rows, shareOf]);

  const doubtful = React.useMemo<DoubtfulRow[]>(
    () =>
      rows.flatMap((row) => {
        const preview = row.normalized_data?.__preview as { reason?: string; suggestion?: { label?: string } } | undefined;
        return row.action === "SKIP" && preview?.suggestion?.label ? [{ row, reason: preview.reason ?? "", label: preview.suggestion.label }] : [];
      }),
    [rows]
  );
  const doubtfulIds = React.useMemo(() => new Set(doubtful.map(({ row }) => row.id)), [doubtful]);

  const total = overview.totalAmount;
  const net = round(artists.reduce((sum, artist) => sum + artist.net, 0));
  const commission = round(artists.reduce((sum, artist) => sum + artist.gross - artist.net, 0));
  const nobody = overview.unmatched.amount;
  const flow = [
    { label: "Артистам", amount: net, bar: "bg-emerald-400" },
    { label: "Комиссия", amount: commission, bar: "bg-[#7b61ff]" },
    { label: "Без артиста", amount: nobody, bar: "bg-amber-400" }
  ];

  const differs = overview.reconciliation.some((line) => line.difference !== null && (line.label === "Количество" ? line.difference !== 0 : !isRounding(line.difference, line.readTotal)));
  const lost = nobody - doubtful.reduce((sum, { row }) => sum + toNumber(row.gross_amount), 0);
  const steps: Array<Step & { key: StepKey }> = [
    { key: "file", label: "Файл", hint: differs ? "сумма не сходится" : plural(overview.sourceRows, "строка", "строки", "строк"), state: differs ? "attention" : "done" },
    { key: "match", label: "Совпадения", hint: `${count(overview.matched.groups)} из ${count(overview.groups)}`, state: lost > total * 0.05 ? "attention" : "done" },
    { key: "check", label: "Подтвердить", hint: doubtful.length ? plural(doubtful.length, "спорная", "спорные", "спорных") : "нечего", state: doubtful.length ? "attention" : "done" },
    { key: "artists", label: "Кому сколько", hint: plural(artists.length, "артист", "артиста", "артистов"), state: "done" },
    { key: "pay", label: "Начислить", hint: paid ? "начислено" : "ещё не начислено", state: paid ? "done" : "todo" }
  ];
  const index = steps.findIndex((entry) => entry.key === step);
  const next = steps[index + 1];
  const go = (key: string) => {
    setStep(key as StepKey);
    top.current?.scrollIntoView({ block: "start" });
  };

  const apply = () => {
    const allocations = rows.flatMap((row) => {
      if (typedAmount(edits[row.id]) === null) return [];
      const share = shareOf(row);
      return Math.abs(share.net - toNumber(row.net_amount)) < 0.005 ? [] : [{ rowId: row.id, netAmount: share.net }];
    });
    onApply({ allocations, reportQuarter: period.quarter, reportYear: period.year });
  };

  return (
    <div ref={top} className="scroll-mt-4 space-y-4">
      <section className={cn(card, "p-5")}>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div>
            <p className="text-[14px] text-white/60">Всего в отчёте</p>
            <p className="text-[28px] font-semibold leading-tight tabular-nums text-white">{money(total)}</p>
          </div>
          <a href={`/api/admin/catalog-sync/imports/finance/${item.id}/details.xlsx`} className={plain}><Download className="h-4 w-4" /> Подробности в Excel</a>
        </div>
        <div aria-hidden className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-white/[0.06]">
          {flow.map((part) => (part.amount > 0 && total > 0 ? <div key={part.label} className={part.bar} style={{ width: `${(part.amount / total) * 100}%` }} /> : null))}
        </div>
        <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-[14px]">
          {flow.map((part) => (
            <div key={part.label} className="flex items-center gap-2">
              <span aria-hidden className={cn("h-2.5 w-2.5 rounded-full", part.bar)} />
              <dt className="text-white/60">{part.label}</dt>
              <dd className="font-medium tabular-nums text-white">{money(part.amount)}</dd>
            </div>
          ))}
        </dl>
        {item.summary?.commissionAlreadyDeducted ? <p className="mt-3 text-[14px] text-white/60">Комиссию не берём: в файле сумма уже без неё.</p> : null}
      </section>

      <section className={cn(card, "px-3 py-5 sm:px-5")}>
        <Stepper steps={steps} current={step} onSelect={go} />
        <p className="mt-3 text-center text-[14px] text-white sm:hidden">{steps[index].label}: <span className="text-white/60">{steps[index].hint}</span></p>
      </section>

      {step === "file" ? <FileStep overview={overview} meta={meta} columns={item.auto_detected_map ?? null} /> : null}
      {step === "match" ? <MatchStep overview={overview} checkRowIds={doubtfulIds} onCheck={() => go("check")} /> : null}
      {step === "check" ? <CheckStep items={doubtful} editable={item.status === "PREVIEW"} busy={confirming} onConfirm={onConfirm} /> : null}
      {step === "artists" ? (
        <ArtistsStep artists={artists} editable={!paid} edits={edits} shareOf={shareOf} onEdit={(rowId, value) => setEdits((current) => ({ ...current, [rowId]: value }))} />
      ) : null}
      {step === "pay" ? (
        <>
          <section className={cn(card, "p-5")}>
            <h2 className="text-[17px] font-semibold text-white">{paid ? `Начислено за ${period.quarter} квартал ${period.year}` : "Начислить артистам"}</h2>
            <p className="mt-1 max-w-[70ch] text-[14px] leading-relaxed text-white/60">
              {paid
                ? `${plural(artists.length, "артист получил", "артиста получили", "артистов получили")} ${money(net)}. Отчёт уже в их кабинетах.`
                : "До нажатия кнопки балансы не меняются. После неё у каждого артиста появится отчёт за выбранный квартал. Начисление можно отменить."}
            </p>
            {!paid && doubtful.length > 0 ? (
              <p className="mt-4 text-[14px] leading-relaxed text-amber-200">
                {plural(doubtful.length, "спорная строка не подтверждена", "спорные строки не подтверждены", "спорных строк не подтверждено")}. Эти деньги уйдут в «Нераспределённое».{" "}
                <button type="button" onClick={() => go("check")} className="underline underline-offset-4 hover:text-white">Посмотреть</button>
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap items-end gap-3">
              {!paid ? (
                <>
                  <label className="text-[13.5px] text-white/60">
                    <span className="mb-1.5 block">За какой квартал</span>
                    <select value={period.quarter} onChange={(event) => setPeriod({ ...period, quarter: Number(event.target.value) })} className={cn(field, "bg-[#0f1016]")}>
                      {[1, 2, 3, 4].map((quarter) => <option key={quarter} value={quarter}>{quarter} квартал</option>)}
                    </select>
                  </label>
                  <label className="text-[13.5px] text-white/60">
                    <span className="mb-1.5 block">Год</span>
                    <input type="number" min={2020} max={3000} value={period.year} onChange={(event) => setPeriod({ ...period, year: Number(event.target.value) })} className={cn(field, "w-[100px]")} />
                  </label>
                  <button type="button" disabled={busy !== null || artists.length === 0} onClick={apply} className={primary}>
                    {busy === "apply" ? "Начисляем…" : `Начислить ${money(net)}`}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    if (window.confirm(`Отменить начисление ${money(net)}? Эти деньги уйдут с балансов артистов, отчёт за квартал пропадёт.`)) onRollback({ reportQuarter: period.quarter, reportYear: period.year });
                  }}
                  className={plain}
                >
                  {busy === "rollback" ? "Отменяем…" : "Отменить начисление"}
                </button>
              )}
            </div>
          </section>
          {paid ? <FinanceImportMailingPanel importId={item.id} /> : null}
        </>
      ) : null}

      {next ? (
        <div className="flex justify-end">
          <button type="button" onClick={() => go(next.key)} className={primary}>Дальше: {next.label.toLowerCase()} <ArrowRight className="h-4 w-4" /></button>
        </div>
      ) : null}
    </div>
  );
}

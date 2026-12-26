"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";

import { call, errorText, ghostButton, inputClass, Notice, primaryButton } from "@/components/dashboard/partner-platform-ui";
import type { RecoupedExpense, ReleaseBreakdown } from "@/lib/partner-platform-payouts";

export interface SplitView {
  id?: string;
  name: string;
  email: string | null;
  role: string;
  percent: number;
}

const COLORS = ["#a78bfa", "#34d399", "#f59e0b", "#60a5fa", "#f472b6", "#22d3ee", "#fb7185", "#a3e635"];

/** A ring of who gets what from a release: the artist first, then each participant. */
export function SplitRing({ ownerName, splits, size = 112 }: { ownerName: string; splits: SplitView[]; size?: number }) {
  const given = splits.reduce((sum, split) => sum + (Number(split.percent) || 0), 0);
  const parts = [{ name: ownerName, percent: Math.max(0, 100 - given) }, ...splits.map((split) => ({ name: split.name || "Участник", percent: Number(split.percent) || 0 }))].filter((part) => part.percent > 0);
  const radius = 15.9155;
  let offset = 25;
  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 42 42" width={size} height={size} className="shrink-0 -rotate-0" aria-hidden>
        <circle cx="21" cy="21" r={radius} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="6" />
        {parts.map((part, index) => {
          const dash = `${part.percent} ${100 - part.percent}`;
          const element = <circle key={index} cx="21" cy="21" r={radius} fill="none" stroke={COLORS[index % COLORS.length]} strokeWidth="6" strokeDasharray={dash} strokeDashoffset={offset} />;
          offset -= part.percent;
          return element;
        })}
      </svg>
      <ul className="grid min-w-0 gap-1 text-[12.5px]">
        {parts.map((part, index) => (
          <li key={index} className="flex min-w-0 items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLORS[index % COLORS.length] }} />
            <span className="truncate text-white/80">{part.name}</span>
            <span className="ml-auto pl-2 font-semibold text-white">{Math.round(part.percent * 100) / 100}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Participants of one release and their percent of the artist's money. The label edits them from
 * the artist card (endpoint /api/partner/platform/payouts), the artist from his release (/api/label/splits).
 */
export function SplitEditor({ releaseId, ownerName, initial, endpoint, load = false, refresh = true }: { releaseId: string; ownerName: string; initial: SplitView[]; endpoint: string; load?: boolean; refresh?: boolean }) {
  const router = useRouter();
  const [rows, setRows] = React.useState<SplitView[]>(initial);
  // The wizard opens it on a draft: fetch what was saved before.
  React.useEffect(() => {
    if (!load) return;
    let alive = true;
    void fetch(`${endpoint}?releaseId=${encodeURIComponent(releaseId)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { splits?: SplitView[] } | null) => {
        if (alive && Array.isArray(payload?.splits) && payload.splits.length) setRows(payload.splits);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [load, endpoint, releaseId]);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const total = rows.reduce((sum, row) => sum + (Number(row.percent) || 0), 0);

  const change = (index: number, patch: Partial<SplitView>) => setRows(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));

  async function save() {
    setBusy(true);
    setMessage(null);
    const result = await call(endpoint, "POST", { action: "splits", releaseId, splits: rows.map((row) => ({ ...row, percent: Number(row.percent) })) });
    setBusy(false);
    if (!result.ok) return setMessage({ tone: "error", text: errorText(result.data, "Не удалось сохранить.") });
    if (Array.isArray(result.data.splits)) setRows(result.data.splits as SplitView[]);
    const notified = typeof result.data.notified === "number" ? result.data.notified : 0;
    const invited = typeof result.data.invited === "number" ? result.data.invited : 0;
    const mail = invited ? (notified === invited ? ` Новым участникам ушло письмо (${notified}).` : ` Письмо новым участникам не ушло — почта лейбла сейчас недоступна, они увидят долю в отчётах.`) : "";
    setMessage({ tone: "ok", text: `Сохранено — со следующего отчёта деньги делятся так.${mail}` });
    if (refresh) router.refresh();
  }

  return (
    <div className="grid gap-3">
      <SplitRing ownerName={ownerName} splits={rows} size={96} />
      {rows.map((row, index) => (
        <div key={row.id ?? index} className="grid gap-2 rounded-2xl border border-white/[0.06] bg-black/20 p-2.5 sm:grid-cols-[1.2fr_1fr_1.3fr_88px_36px]">
          <input value={row.name} onChange={(event) => change(index, { name: event.target.value })} placeholder="Имя" className={`${inputClass} h-10`} aria-label="Имя участника" />
          <input value={row.role} onChange={(event) => change(index, { role: event.target.value })} placeholder="Битмейкер, фит…" className={`${inputClass} h-10`} aria-label="Роль" />
          <input value={row.email ?? ""} onChange={(event) => change(index, { email: event.target.value })} placeholder="Почта участника" className={`${inputClass} h-10`} aria-label="Почта участника" inputMode="email" />
          <div className="relative">
            <input
              value={String(row.percent || "")}
              onChange={(event) => change(index, { percent: Number(event.target.value.replace(",", ".").replace(/[^\d.]/gu, "")) || 0 })}
              placeholder="%"
              className={`${inputClass} h-10 pr-7`}
              inputMode="decimal"
              aria-label="Доля, %"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-white/50">%</span>
          </div>
          <button type="button" onClick={() => setRows(rows.filter((_, at) => at !== index))} className="grid h-10 w-9 place-items-center rounded-xl text-white/60 hover:bg-white/[0.06] hover:text-white" aria-label="Убрать участника">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      <p className={`text-[12.5px] ${total > 100 ? "text-rose-300" : "text-white/60"}`}>
        Проценты — от денег артиста с этого релиза. {ownerName} оставляет себе {Math.max(0, Math.round((100 - total) * 100) / 100)}%.
        {" "}Почта обязательна: участнику придёт письмо, а его часть будет в кабинете под этой почтой. Никого не указали — весь доход артиста остаётся артисту.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setRows([...rows, { name: "", email: "", role: "", percent: 0 }])} className={ghostButton} disabled={rows.length >= 12}>
          <Plus className="h-4 w-4" /> Участник
        </button>
        <button type="button" onClick={save} disabled={busy || total > 100} className={primaryButton}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Сохранить доли
        </button>
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </div>
  );
}

const rubles = (value: number) => `${new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} ₽`;
const shortDay = (value: string) => new Date(value).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Moscow" });

export interface BreakdownLine {
  role: "owner" | "participant";
  gross: number;
  recouped: number;
  amount: number;
  breakdown: ReleaseBreakdown[];
  recoupedItems: RecoupedExpense[];
}

/** "How it was counted", the same as in the PDF: each release → the share → each participant → yours, then expenses. */
export function PayoutBreakdownView({ line, ownerLabel = "Ваши" }: { line: BreakdownLine; ownerLabel?: string }) {
  const row = (label: React.ReactNode, value: React.ReactNode, strong = false) => (
    <div className={`flex items-baseline justify-between gap-3 py-1 ${strong ? "font-semibold text-white" : "text-white/65"}`}>
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
  return (
    <div className="grid gap-3 text-[13px]">
      {line.breakdown.map((entry) => (
        <div key={entry.releaseId} className="rounded-2xl border border-white/[0.06] bg-black/20 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-white/[0.06] pb-1.5">
            <span className="min-w-0 break-words font-semibold text-white">
              «{entry.title}»{line.role === "participant" ? <span className="font-normal text-white/60"> — {entry.ownerName}</span> : null}
            </span>
            <span className="shrink-0 text-white/55 tabular-nums">доход {rubles(entry.income)}</span>
          </div>
          {line.role === "owner" ? (
            <>
              {row(`${ownerLabel} ${entry.share}% по договору`, rubles(entry.shareAmount))}
              {entry.participants.map((part) =>
                row(
                  <>
                    {part.name}
                    {part.role ? <span className="text-white/50"> ({part.role})</span> : null} — {part.percent}%
                  </>,
                  `− ${rubles(part.amount)}`
                )
              )}
              {row(entry.participants.length ? `С релиза (${entry.percent}% доли)` : "С релиза", rubles(entry.amount), true)}
            </>
          ) : (
            <>
              {row(`Доля артиста ${entry.share}% по договору`, rubles(entry.shareAmount))}
              {row(`${entry.percent}% от доли артиста`, rubles(entry.amount), true)}
            </>
          )}
        </div>
      ))}
      {line.recoupedItems.length ? (
        <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-3">
          <div className="border-b border-white/[0.06] pb-1.5 font-semibold text-white">Удержания в счёт расходов лейбла</div>
          {line.recoupedItems.map((item) => (
            <div key={item.id} className="grid gap-0.5 border-b border-white/[0.04] py-1.5 last:border-0">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-white/80">
                  {item.title} <span className="text-white/50">· {shortDay(item.createdAt)}</span>
                </span>
                <span className="shrink-0 text-white/80 tabular-nums">{rubles(item.amount)}</span>
              </div>
              <div className="flex flex-wrap gap-x-4 text-[12px] text-white/60">
                {item.before > 0 ? <span>раньше удержано {rubles(item.before)}</span> : null}
                <span className="text-white/75">в этом квартале − {rubles(item.now)}</span>
                <span className={item.left > 0 ? "" : "text-emerald-300"}>{item.left > 0 ? `осталось ${rubles(item.left)}` : "возвращён полностью"}</span>
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-3">
        {row(line.role === "owner" ? "Начислено с релизов" : "Начислено", rubles(line.gross))}
        {line.recouped > 0 ? row("Удержано в счёт расходов", `− ${rubles(line.recouped)}`) : null}
        {row("К выплате", rubles(line.amount), true)}
      </div>
    </div>
  );
}

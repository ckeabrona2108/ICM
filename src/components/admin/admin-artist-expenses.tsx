"use client";

import * as React from "react";
import { Loader2, Trash2 } from "lucide-react";

import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, expenseTitle, type ArtistExpenseLedger, type ExpenseCategory, type ExpenseLine } from "@/lib/artist-expenses-shared";
import { formatRubCurrency } from "@/lib/currency-format";

type Upcoming = { reportId: string; label: string; reward: number; writtenOff: number; payable: number; closing: number; override: number | null; lines: ExpenseLine[] };
type View = { expenses: ArtistExpenseLedger; carried: ExpenseLine[]; upcoming: Upcoming[]; labels: Record<string, string> };

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric" });

/**
 * Our expenses on this artist. Pending ones are withheld from the next report he agrees; what the
 * reward does not cover carries on. The act PDF of every report shows this block.
 */
export function AdminArtistExpenses({ userId }: { userId: string }) {
  const [ledger, setLedger] = React.useState<ArtistExpenseLedger | null>(null);
  const [upcoming, setUpcoming] = React.useState<Upcoming[]>([]);
  const [carried, setCarried] = React.useState<ExpenseLine[]>([]);
  const [labels, setLabels] = React.useState<Record<string, string>>({});
  const [category, setCategory] = React.useState<ExpenseCategory>("advertising");
  const [amount, setAmount] = React.useState("");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const call = React.useCallback(
    async (init?: RequestInit, query = "") => {
      setBusy(true);
      setError(null);
      try {
        const response = await fetch(`/api/admin/users/${userId}/expenses${query}`, init);
        const payload = (await response.json().catch(() => null)) as (Partial<View> & { error?: string }) | null;
        if (!response.ok || !payload?.expenses) throw new Error(payload?.error ?? "Не удалось сохранить расходы.");
        setLedger(payload.expenses);
        setUpcoming(payload.upcoming ?? []);
        setCarried(payload.carried ?? []);
        setLabels(payload.labels ?? {});
        return true;
      } catch (callError) {
        setError(callError instanceof Error ? callError.message : "Не удалось сохранить расходы.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [userId]
  );

  React.useEffect(() => {
    void call();
  }, [call]);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const ok = await call({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ category, amount, note }) });
    if (ok) {
      setAmount("");
      setNote("");
    }
  };

  const pendingTotal = ledger?.pending.reduce((sum, item) => sum + item.amount, 0) ?? 0;
  const owed = (ledger?.carried ?? 0) + pendingTotal;

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-[#15161d]/90 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold text-white">Расходы на артиста</h2>
          <p className="mt-1 max-w-[640px] text-[13px] text-white/58">
            Удерживаются из следующего отчёта, который артист согласует: весь долг, но не больше начислений за квартал. Если начислений не хватает, остаток переносится на следующий квартал. У каждого расхода свой номер: артист видит его в отчёте, в кошельке и в акте.
          </p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-black/20 px-3 py-2 text-right">
          <p className="text-[12px] text-white/50">К удержанию</p>
          <p className="text-[16px] font-semibold text-white">{formatRubCurrency(owed)}</p>
          {ledger && ledger.carried > 0 ? <p className="text-[11.5px] text-white/45">из них с прошлых кварталов {formatRubCurrency(ledger.carried)}</p> : null}
        </div>
      </div>

      <form onSubmit={add} className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)_minmax(0,1.4fr)_auto]">
        <select
          value={category}
          onChange={(event) => setCategory(event.target.value as ExpenseCategory)}
          className="h-10 rounded-xl border border-white/[0.1] bg-black/30 px-3 text-[13.5px] text-white outline-none"
        >
          {EXPENSE_CATEGORIES.map((item) => (
            <option key={item} value={item}>
              {EXPENSE_CATEGORY_LABEL[item]}
            </option>
          ))}
        </select>
        <input
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          inputMode="decimal"
          placeholder="Сумма, ₽"
          className="h-10 rounded-xl border border-white/[0.1] bg-black/30 px-3 text-[13.5px] text-white outline-none placeholder:text-white/35"
        />
        <input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={300}
          placeholder="За что (артист это увидит)"
          className="h-10 rounded-xl border border-white/[0.1] bg-black/30 px-3 text-[13.5px] text-white outline-none placeholder:text-white/35"
        />
        <button
          type="submit"
          disabled={busy || !amount.trim()}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-white px-4 text-[13.5px] font-semibold text-black disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Добавить
        </button>
      </form>
      {error ? <p className="mt-2 text-[13px] text-rose-300">{error}</p> : null}

      {ledger && ledger.pending.length > 0 ? (
        <div className="mt-4 space-y-1.5">
          <p className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-white/45">Ждут удержания</p>
          {ledger.pending.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2">
              <div className="min-w-0">
                <p className="text-[13.5px] text-white">
                  {expenseTitle(item)} · {EXPENSE_CATEGORY_LABEL[item.category]}
                </p>
                <p className="truncate text-[12px] text-white/45">
                  {dateFormat.format(new Date(item.createdAt))}
                  {item.note ? ` · ${item.note}` : ""}
                  {item.note && !item.requestId && !item.noteForArtist ? " (видно только вам)" : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[14px] font-semibold text-white">{formatRubCurrency(item.amount)}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void call({ method: "DELETE" }, `?expenseId=${encodeURIComponent(item.id)}`)}
                  aria-label="Удалить расход"
                  className="rounded-lg p-1.5 text-white/45 hover:bg-white/[0.06] hover:text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {carried.length > 0 ? (
        <div className="mt-4 space-y-1.5">
          <p className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-white/45">Перенесено с прошлых отчётов</p>
          {carried.map((line) => (
            <div key={line.expense?.id ?? "earlier"} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2 text-[13.5px]">
              <span className="min-w-0 text-white">
                {expenseTitle(line.expense)}
                {line.expense ? ` · ${EXPENSE_CATEGORY_LABEL[line.expense.category]}` : ""}
              </span>
              <span className="shrink-0 tabular-nums text-white/70">
                осталось <b className="text-white">{formatRubCurrency(line.left)}</b>
                {line.expense ? ` из ${formatRubCurrency(line.expense.amount)}` : ""}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {owed > 0 && upcoming.length > 0 ? (
        <div className="mt-4 space-y-1.5">
          <p className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-white/45">Будет удержано при согласовании</p>
          {upcoming.map((item) => (
            <UpcomingRow key={item.reportId} item={item} busy={busy} onSave={(value) => call({ method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reportId: item.reportId, amount: value }) })} />
          ))}
        </div>
      ) : null}

      {ledger && ledger.history.length > 0 ? (
        <div className="mt-4 space-y-1.5">
          <p className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-white/45">Удержано по отчётам</p>
          {[...ledger.history].reverse().map((entry) => (
            <div key={entry.reportId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2 text-[13px] text-white/70">
              <span>
                {labels[entry.reportId] ? <b className="text-white/85">{labels[entry.reportId]} · </b> : null}
                {dateFormat.format(new Date(entry.settledAt))}
              </span>
              <span>
                начислено {formatRubCurrency(entry.reward)} · удержано <b className="text-white">{formatRubCurrency(entry.writtenOff)}</b> · выплачено {formatRubCurrency(entry.payable)}
                {entry.closing > 0 ? ` · перенесено ${formatRubCurrency(entry.closing)}` : ""}
              </span>
              <WithheldFor lines={entry.lines} />
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function WithheldFor({ lines }: { lines: ExpenseLine[] }) {
  const taken = lines.filter((line) => line.withheld > 0);
  if (!taken.length) return null;
  return <p className="w-full text-[12.5px] text-white/55">За что: {taken.map((line) => `${expenseTitle(line.expense)} — ${formatRubCurrency(line.withheld)}`).join(", ")}</p>;
}

/** One report the artist has not agreed yet: what goes to expenses, and the admin's own sum if needed. */
function UpcomingRow({ item, busy, onSave }: { item: Upcoming; busy: boolean; onSave: (value: string | null) => Promise<boolean> }) {
  const [editing, setEditing] = React.useState(false);
  const [value, setValue] = React.useState("");
  return (
    <div className="rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2 text-[13px] text-white/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <b className="text-white/85">{item.label}</b> · начислено {formatRubCurrency(item.reward)} · удержим <b className="text-white">{formatRubCurrency(item.writtenOff)}</b> · к выплате {formatRubCurrency(item.payable)}
          {item.closing > 0 ? ` · останется долг ${formatRubCurrency(item.closing)}` : ""}
          {item.override !== null ? <span className="ml-1.5 rounded-md bg-amber-400/15 px-1.5 py-0.5 text-[11.5px] text-amber-200">сумма задана вручную</span> : null}
        </span>
        <span className="flex gap-1.5">
          {item.override !== null ? (
            <button type="button" disabled={busy} onClick={() => void onSave(null)} className="rounded-lg border border-white/[0.1] px-2.5 py-1 text-[12px] text-white/70 hover:bg-white/[0.06]">
              Удержать весь долг
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setValue(String(item.writtenOff));
              setEditing((open) => !open);
            }}
            className="rounded-lg border border-white/[0.1] px-2.5 py-1 text-[12px] text-white/70 hover:bg-white/[0.06]"
          >
            Изменить сумму
          </button>
        </span>
      </div>
      <WithheldFor lines={item.lines} />
      {editing ? (
        <form
          className="mt-2 flex flex-wrap items-center gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (await onSave(value)) setEditing(false);
          }}
        >
          <input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            inputMode="decimal"
            className="h-9 w-36 rounded-lg border border-white/[0.1] bg-black/30 px-3 text-[13px] text-white outline-none"
          />
          <button type="submit" disabled={busy} className="h-9 rounded-lg bg-white px-3 text-[12.5px] font-semibold text-black disabled:opacity-50">
            Сохранить
          </button>
          <span className="text-[12px] text-white/45">0 — в этом квартале не удерживать. Больше начислений не удержится.</span>
        </form>
      ) : null}
    </div>
  );
}

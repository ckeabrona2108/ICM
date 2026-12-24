"use client";

import Link from "next/link";
import * as React from "react";
import { Check, Copy, Loader2 } from "lucide-react";

import { EXPENSE_CATEGORY_LABEL } from "@/lib/artist-expenses-shared";
import { formatRubCurrency } from "@/lib/currency-format";
import type { AdminExpenseRequest } from "@/lib/expense-requests";
import { EXPENSE_REQUEST_STATUS_LABEL } from "@/lib/expense-requests-shared";
import { cn } from "@/lib/utils";

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const tone: Record<AdminExpenseRequest["status"], string> = {
  pending: "bg-amber-400/12 text-amber-200",
  approved: "bg-emerald-400/12 text-emerald-200",
  rejected: "bg-rose-400/12 text-rose-200",
  withdrawn: "bg-white/[0.06] text-white/50"
};

function CopyButton({ value }: { value: string }) {
  const [done, setDone] = React.useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(value);
        setDone(true);
        window.setTimeout(() => setDone(false), 1200);
      }}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-white/50 hover:bg-white/[0.06] hover:text-white"
      aria-label="Скопировать"
    >
      {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

/**
 * Artists' requests to pay an expense. Pay it yourself by SBP, then «Одобрить — перевёл»: the sum
 * becomes an expense withheld from the artist's next agreed reports. Or decline with a reason.
 */
export function AdminExpenseRequestsClient({ initialRequests }: { initialRequests: AdminExpenseRequest[] }) {
  const [requests, setRequests] = React.useState(initialRequests);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [rejecting, setRejecting] = React.useState<string | null>(null);
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const act = async (item: AdminExpenseRequest, action: "approve" | "reject") => {
    if (action === "approve" && !window.confirm(`Вы перевели ${formatRubCurrency(item.amount)} по СБП на ${item.phone} (${item.bankName}, ${item.recipientName})? После этого сумма станет расходом артиста и удержится из его отчётов.`)) return;
    setBusyId(item.id);
    setError(null);
    try {
      const response = await fetch("/api/admin/expense-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, userId: item.userId, requestId: item.id, reason })
      });
      const payload = (await response.json().catch(() => null)) as { requests?: AdminExpenseRequest[]; error?: string } | null;
      if (!response.ok || !payload?.requests) throw new Error(payload?.error ?? "Не удалось сохранить решение.");
      setRequests(payload.requests);
      setRejecting(null);
      setReason("");
    } catch (actError) {
      setError(actError instanceof Error ? actError.message : "Не удалось сохранить решение.");
    } finally {
      setBusyId(null);
    }
  };

  const open = requests.filter((item) => item.status === "pending");
  const done = requests.filter((item) => item.status !== "pending");

  const card = (item: AdminExpenseRequest) => (
    <div key={item.id} className="rounded-2xl border border-white/[0.08] bg-[#15161d]/90 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-white">
            {EXPENSE_CATEGORY_LABEL[item.category]} · {formatRubCurrency(item.amount)}
          </p>
          <p className="mt-1 text-[13.5px] text-white/75">{item.purpose}</p>
          <p className="mt-1 text-[12.5px] text-white/45">
            <Link href={`/admin/users/${item.userId}`} className="text-white/70 underline-offset-2 hover:underline">
              {item.user.name || item.user.email || item.userId}
            </Link>{" "}
            · {dateFormat.format(new Date(item.createdAt))}
            {item.owed > 0 ? ` · уже к удержанию ${formatRubCurrency(item.owed)}` : ""}
          </p>
        </div>
        <span className={cn("rounded-full px-2.5 py-1 text-[12px] font-semibold", tone[item.status])}>{EXPENSE_REQUEST_STATUS_LABEL[item.status]}</span>
      </div>

      {item.status === "pending" && item.allowance ? (
        <p className={cn("mt-2 text-[13px]", item.amount > item.allowance.recommended ? "text-amber-200" : "text-white/60")}>
          {item.allowance.quarters.length
            ? `Рекомендовано до ${formatRubCurrency(item.allowance.recommended)}: средний квартал ${formatRubCurrency(item.allowance.average)} (${item.allowance.quarters.map((q) => `${q.label} — ${formatRubCurrency(q.amount)}`).join(", ")})${item.allowance.owed > 0 ? `, уже к удержанию ${formatRubCurrency(item.allowance.owed)}` : ""}.`
            : "Отчётов о начислениях пока нет — рекомендовать нечего."}
          {item.allowance.quarters.length && item.amount > item.allowance.recommended ? " Просит больше рекомендованного." : ""}
        </p>
      ) : null}

      <div className="mt-3 grid gap-1.5 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2.5 text-[13px] sm:grid-cols-3">
        <p className="text-white/55">
          Получатель: <span className="text-white">{item.recipientName}</span> <CopyButton value={item.recipientName} />
        </p>
        <p className="text-white/55">
          СБП: <span className="text-white tabular-nums">{item.phone}</span> <CopyButton value={item.phone} />
        </p>
        <p className="text-white/55">
          Банк: <span className="text-white">{item.bankName}</span>
        </p>
      </div>

      {item.status === "rejected" && item.rejectionReason ? <p className="mt-2 text-[13px] text-rose-200/90">Причина: {item.rejectionReason}</p> : null}
      {item.decidedAt && item.status !== "pending" ? <p className="mt-2 text-[12.5px] text-white/40">Решение: {dateFormat.format(new Date(item.decidedAt))}</p> : null}

      {item.status === "pending" ? (
        rejecting === item.id ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={400}
              placeholder="Причина отказа — артист её увидит"
              className="h-10 min-w-[260px] flex-1 rounded-xl border border-white/[0.1] bg-black/30 px-3 text-[13.5px] text-white outline-none placeholder:text-white/35"
            />
            <button type="button" disabled={busyId === item.id} onClick={() => void act(item, "reject")} className="h-10 rounded-xl bg-rose-500/90 px-4 text-[13.5px] font-semibold text-white disabled:opacity-50">
              Отклонить
            </button>
            <button type="button" onClick={() => setRejecting(null)} className="h-10 rounded-xl border border-white/[0.12] px-4 text-[13.5px] font-semibold text-white/75">
              Отмена
            </button>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyId === item.id}
              onClick={() => void act(item, "approve")}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-[13.5px] font-semibold text-black disabled:opacity-50"
            >
              {busyId === item.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Одобрить — перевёл
            </button>
            <button
              type="button"
              onClick={() => {
                setRejecting(item.id);
                setReason("");
              }}
              className="h-10 rounded-xl border border-white/[0.12] px-4 text-[13.5px] font-semibold text-white/75 hover:bg-white/[0.06]"
            >
              Отклонить
            </button>
          </div>
        )
      ) : null}
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] font-semibold text-white">Заявки на расходы</h1>
        <p className="mt-1 max-w-[720px] text-[14px] text-white/58">
          Артист просит оплатить бит, сведение, рекламу и т.п. Переведите деньги по СБП сами и нажмите «Одобрить — перевёл»: сумма станет расходом артиста и удержится из его следующих согласованных отчётов, а в акте появится по видам. Отказ — с причиной, артист её увидит.
        </p>
      </div>
      {error ? <p className="text-[13.5px] text-rose-300">{error}</p> : null}
      <section className="space-y-3">
        <h2 className="text-[16px] font-semibold text-white">Ждут решения · {open.length}</h2>
        {open.length === 0 ? <p className="text-[14px] text-white/50">Новых заявок нет.</p> : open.map(card)}
      </section>
      {done.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-[16px] font-semibold text-white">Решённые</h2>
          {done.map(card)}
        </section>
      ) : null}
    </div>
  );
}

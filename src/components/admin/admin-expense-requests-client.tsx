"use client";

import Link from "next/link";
import * as React from "react";
import { Check, Copy, Loader2, Paperclip } from "lucide-react";

import { EXPENSE_CATEGORY_LABEL } from "@/lib/artist-expenses-shared";
import { formatRubCurrency } from "@/lib/currency-format";
import type { AdminExpenseRequest } from "@/lib/expense-requests";
import { EXPENSE_RECEIPT_LABEL, EXPENSE_REQUEST_STATUS_LABEL, bankNameMatchesContract, effectiveReceiptState } from "@/lib/expense-requests-shared";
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

  const [paying, setPaying] = React.useState<string | null>(null);
  const [bankShownName, setBankShownName] = React.useState("");
  const [operationId, setOperationId] = React.useState("");
  const [receipt, setReceipt] = React.useState<{ key: string; name: string; type: string } | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [resolving, setResolving] = React.useState<string | null>(null);
  const [resolveNote, setResolveNote] = React.useState("");

  const startPaying = (id: string | null) => {
    setPaying(id);
    setBankShownName("");
    setOperationId("");
    setReceipt(null);
    setError(null);
  };

  const uploadReceipt = async (item: AdminExpenseRequest, file: File) => {
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("userId", item.userId);
      const response = await fetch("/api/admin/expense-requests/receipt", { method: "POST", body: form });
      const payload = (await response.json().catch(() => null)) as { key?: string; name?: string; type?: string; error?: string } | null;
      if (!response.ok || !payload?.key) throw new Error(payload?.error ?? "Не удалось загрузить чек.");
      setReceipt({ key: payload.key, name: payload.name ?? file.name, type: payload.type ?? file.type });
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Не удалось загрузить чек.");
    } finally {
      setUploading(false);
    }
  };

  const act = async (item: AdminExpenseRequest, action: "approve" | "reject" | "resolve") => {
    setBusyId(item.id);
    setError(null);
    try {
      const response = await fetch("/api/admin/expense-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, userId: item.userId, requestId: item.id, reason, bankShownName, operationId, receipt, note: resolveNote })
      });
      const payload = (await response.json().catch(() => null)) as { requests?: AdminExpenseRequest[]; error?: string } | null;
      if (!response.ok || !payload?.requests) throw new Error(payload?.error ?? "Не удалось сохранить решение.");
      setRequests(payload.requests);
      setRejecting(null);
      setReason("");
      setResolving(null);
      setResolveNote("");
      startPaying(null);
    } catch (actError) {
      setError(actError instanceof Error ? actError.message : "Не удалось сохранить решение.");
    } finally {
      setBusyId(null);
    }
  };

  const open = requests.filter((item) => item.status === "pending");
  const disputed = requests.filter((item) => effectiveReceiptState(item.receipt) === "disputed");
  const done = requests.filter((item) => item.status !== "pending" && effectiveReceiptState(item.receipt) !== "disputed");

  const card = (item: AdminExpenseRequest) => (
    <div key={item.id} className="rounded-2xl border border-white/[0.08] bg-[#15161d]/90 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-white">
            Заявка № {item.number} · {EXPENSE_CATEGORY_LABEL[item.category]} · {formatRubCurrency(item.amount)}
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

      {item.payment ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-white/55">
          <span>
            В банке: <span className="text-white/85">{item.payment.bankShownName}</span>
          </span>
          <span>
            Операция: <span className="tabular-nums text-white/85">{item.payment.operationId}</span>
          </span>
          <a href={`/api/finance/expense-requests/receipt?userId=${encodeURIComponent(item.userId)}&requestId=${encodeURIComponent(item.id)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-violet-200 hover:underline">
            <Paperclip className="h-3.5 w-3.5" /> Чек
          </a>
        </div>
      ) : null}
      {item.receipt ? (() => {
        const state = effectiveReceiptState(item.receipt)!;
        return (
          <p className={cn("mt-1.5 text-[12.5px]", state === "disputed" ? "font-semibold text-amber-200" : state === "waiting" ? "text-white/55" : "text-emerald-200/80")}>
            {EXPENSE_RECEIPT_LABEL[state]}
            {state === "waiting" ? ` · до ${dateFormat.format(new Date(item.receipt.confirmBy))}` : item.receipt.at ? ` · ${dateFormat.format(new Date(item.receipt.at))}` : ""}
            {item.receipt.note ? <span className="mt-0.5 block whitespace-pre-line font-normal text-white/70">{item.receipt.note}</span> : null}
          </p>
        );
      })() : null}
      {effectiveReceiptState(item.receipt) === "disputed" ? (
        resolving === item.id ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <input value={resolveNote} onChange={(event) => setResolveNote(event.target.value)} maxLength={400} placeholder="Чем закончилось — артист увидит (например: банк подтвердил зачисление)" className="h-10 min-w-[260px] flex-1 rounded-xl border border-white/[0.1] bg-black/30 px-3 text-[13.5px] text-white outline-none placeholder:text-white/35" />
            <button type="button" disabled={busyId === item.id} onClick={() => void act(item, "resolve")} className="h-10 rounded-xl bg-white px-4 text-[13.5px] font-semibold text-black disabled:opacity-50">
              Закрыть спор
            </button>
            <button type="button" onClick={() => setResolving(null)} className="h-10 rounded-xl border border-white/[0.12] px-4 text-[13.5px] font-semibold text-white/75">
              Отмена
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => { setResolving(item.id); setResolveNote(""); }} className="mt-3 h-10 rounded-xl border border-amber-300/30 px-4 text-[13.5px] font-semibold text-amber-100 hover:bg-amber-400/10">
            Разобрались — деньги получены
          </button>
        )
      ) : null}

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
        ) : paying === item.id ? (
          <PayForm
            item={item}
            busy={busyId === item.id}
            uploading={uploading}
            bankShownName={bankShownName}
            operationId={operationId}
            receipt={receipt}
            onBankShownName={setBankShownName}
            onOperationId={setOperationId}
            onFile={(file) => void uploadReceipt(item, file)}
            onSubmit={() => void act(item, "approve")}
            onCancel={() => startPaying(null)}
          />
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => startPaying(item.id)}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-[13.5px] font-semibold text-black"
            >
              Оплачено — прикрепить чек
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
          Артист просит оплатить бит, сведение, рекламу и т.п. Переводите только на имя из договора: перед отправкой банк показывает получателя — впишите это имя, номер операции и прикрепите чек, иначе «Оплачено» не сохранится. Сумма станет расходом артиста и удержится из его следующих согласованных отчётов. Артист подтверждает получение; молчание 3 рабочих дня = получено. Отказ — с причиной.
        </p>
      </div>
      {error ? <p className="text-[13.5px] text-rose-300">{error}</p> : null}
      {disputed.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-[16px] font-semibold text-amber-200">Деньги не пришли · {disputed.length}</h2>
          {disputed.map(card)}
        </section>
      ) : null}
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

/** «Оплачено»: the name the bank showed, the operation number and the receipt — all required. */
function PayForm(props: {
  item: AdminExpenseRequest;
  busy: boolean;
  uploading: boolean;
  bankShownName: string;
  operationId: string;
  receipt: { key: string; name: string; type: string } | null;
  onBankShownName: (value: string) => void;
  onOperationId: (value: string) => void;
  onFile: (file: File) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const { item } = props;
  const typed = props.bankShownName.trim().length > 0;
  const matches = typed && bankNameMatchesContract(props.bankShownName, item.recipientName);
  const ready = matches && props.operationId.replace(/\s/gu, "").length >= 6 && Boolean(props.receipt);
  const input = "h-10 w-full rounded-xl border border-white/[0.1] bg-black/30 px-3 text-[13.5px] text-white outline-none placeholder:text-white/35";
  return (
    <div className="mt-3 space-y-3 rounded-xl border border-white/[0.1] bg-black/25 p-3.5">
      <p className="text-[13px] text-white/60">
        Переведите {formatRubCurrency(item.amount)} по СБП на {item.phone} ({item.bankName}). Перед отправкой банк покажет имя получателя — оно должно совпасть с договором: <span className="text-white">{item.recipientName}</span>.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-[12.5px] font-medium text-white/55">Имя получателя, как показал банк</span>
          <input value={props.bankShownName} onChange={(event) => props.onBankShownName(event.target.value)} placeholder="Алексей В." className={cn(input, "mt-1")} />
          {typed ? (
            <span className={cn("mt-1 block text-[12px]", matches ? "text-emerald-300" : "text-rose-300")}>
              {matches ? "Совпадает с договором" : "Не совпадает с договором — не переводите, свяжитесь с артистом"}
            </span>
          ) : null}
        </label>
        <label className="block">
          <span className="text-[12.5px] font-medium text-white/55">Номер операции из чека</span>
          <input value={props.operationId} onChange={(event) => props.onOperationId(event.target.value)} placeholder="A43581234567890000012345" className={cn(input, "mt-1 tabular-nums")} />
        </label>
      </div>
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/[0.12] px-3.5 py-2 text-[13px] font-semibold text-white/80 hover:bg-white/[0.06]">
        {props.uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
        {props.receipt ? `Чек: ${props.receipt.name}` : "Прикрепить чек (PDF, JPG, PNG)"}
        <input
          type="file"
          accept="application/pdf,image/jpeg,image/png"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) props.onFile(file);
            event.target.value = "";
          }}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!ready || props.busy} onClick={props.onSubmit} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-[13.5px] font-semibold text-black disabled:opacity-40">
          {props.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Оплачено
        </button>
        <button type="button" onClick={props.onCancel} className="h-10 rounded-xl border border-white/[0.12] px-4 text-[13.5px] font-semibold text-white/75">
          Отмена
        </button>
      </div>
    </div>
  );
}

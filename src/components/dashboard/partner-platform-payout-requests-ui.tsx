"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Wallet, X } from "lucide-react";

import { call, CopyField, errorText, formatDate, inputClass, Notice, rub, textareaClass } from "@/components/dashboard/partner-platform-ui";

export const PAYOUT_METHOD_LABELS = {
  card: "Банковская карта",
  sbp: "СБП по номеру телефона",
  account: "Счёт в банке",
  other: "Другое"
} as const;
export type PayoutMethodId = keyof typeof PAYOUT_METHOD_LABELS;

export interface PayoutRequestRow {
  id: string;
  userId: string;
  name: string;
  email: string;
  amount: number;
  lines: Array<{ reportId: string; quarterLabel: string; role: "owner" | "participant"; amount: number }>;
  method: PayoutMethodId;
  details: string;
  comment: string | null;
  createdAt: string;
  status: "pending" | "paid" | "declined" | "cancelled";
  decidedAt: string | null;
  note: string | null;
}

const STATUS: Record<PayoutRequestRow["status"], { label: string; className: string }> = {
  pending: { label: "ждёт выплаты", className: "bg-[color-mix(in_srgb,var(--ux-accent)_20%,transparent)] text-white/85" },
  paid: { label: "выплачено", className: "bg-emerald-400/15 text-emerald-200" },
  declined: { label: "отклонена", className: "bg-rose-400/15 text-rose-200" },
  cancelled: { label: "отозвана", className: "bg-white/[0.06] text-white/50" }
};

function StatusChip({ status }: { status: PayoutRequestRow["status"] }) {
  return <span className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-[12px] ${STATUS[status].className}`}>{STATUS[status].label}</span>;
}

const quarters = (request: PayoutRequestRow) => request.lines.map((line) => `${line.quarterLabel}${line.role === "participant" ? " (участие)" : ""}`).join(", ");

/** The label's list: who asks, how much, where to send, and the answer. */
export function LabelPayoutRequests({ requests }: { requests: PayoutRequestRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [declining, setDeclining] = React.useState<string | null>(null);
  const [reason, setReason] = React.useState("");
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const pending = requests.filter((request) => request.status === "pending");
  const history = requests.filter((request) => request.status !== "pending");

  async function decide(request: PayoutRequestRow, decision: "paid" | "declined") {
    setBusy(`${request.id}:${decision}`);
    setMessage(null);
    const result = await call("/api/partner/platform/payout-requests", "POST", { requestId: request.id, decision, note: decision === "declined" ? reason : null });
    setBusy(null);
    if (!result.ok) return setMessage({ tone: "error", text: errorText(result.data, "Не удалось сохранить.") });
    setDeclining(null);
    setReason("");
    setMessage({ tone: "ok", text: decision === "paid" ? `Отмечено: ${request.name} получил ${rub(request.amount)}. Артисту ушло письмо.` : `Заявка отклонена, ${request.name} увидит причину.` });
    router.refresh();
  }

  return (
    <div className="mt-5 rounded-2xl border border-white/[0.06] bg-black/15 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[16px] font-semibold text-white">
          <Wallet className="h-4 w-4 text-white/60" /> Заявки на выплату
          {pending.length ? <span className="rounded-full bg-[var(--ux-accent)] px-1.5 text-[11px] font-semibold text-white">{pending.length}</span> : null}
        </h3>
        {pending.length ? <span className="text-[12.5px] text-white/55">к выплате {rub(pending.reduce((sum, request) => sum + request.amount, 0))}</span> : null}
      </div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-white/50">
        Артисты сами просят выплату из начисленного и пишут, куда перевести. Переведите деньги своим банком и нажмите «Выплачено» — кварталы из заявки отметятся оплаченными. Не можете выплатить — отклоните и напишите почему.
      </p>
      {message ? <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div> : null}
      {pending.length === 0 ? <p className="mt-3 text-[13px] text-white/45">Новых заявок нет.</p> : null}
      <ul className="mt-3 grid gap-2">
        {pending.map((request) => (
          <li key={request.id} className="rounded-xl bg-white/[0.04] p-3 text-[13.5px]">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1">
              <span className="min-w-0">
                <span className="block break-words font-semibold text-white">{request.name}</span>
                <span className="block break-words text-[12px] text-white/45">{request.email} · подана {formatDate(request.createdAt, true)}</span>
              </span>
              <span className="text-right text-[17px] font-semibold text-white tabular-nums">{rub(request.amount)}</span>
            </div>
            <div className="mt-2 grid gap-1.5 rounded-xl bg-black/25 p-3">
              <div className="text-[12px] text-white/50">Куда: <span className="text-white/85">{PAYOUT_METHOD_LABELS[request.method]}</span></div>
              <CopyField value={request.details} />
              <div className="text-[12px] text-white/50">За что: <span className="text-white/75">{quarters(request)}</span></div>
              {request.comment ? <div className="text-[12px] text-white/50">Комментарий: <span className="text-white/75">«{request.comment}»</span></div> : null}
            </div>
            {declining === request.id ? (
              <div className="mt-2 grid gap-2">
                <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} placeholder="Почему отклоняете, например «Неверный номер карты, пришлите заново»" className={`${textareaClass} min-h-[72px]`} aria-label="Причина отказа" />
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy !== null || reason.trim().length < 3} onClick={() => void decide(request, "declined")} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-400/90 px-3 text-[12.5px] font-semibold text-black disabled:opacity-50">
                    {busy === `${request.id}:declined` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Отклонить заявку
                  </button>
                  <button type="button" onClick={() => setDeclining(null)} className="inline-flex h-9 items-center rounded-xl border border-white/10 px-3 text-[12.5px] text-white/75 hover:bg-white/[0.06]">Отмена</button>
                </div>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={busy !== null} onClick={() => void decide(request, "paid")} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--ux-accent)] px-3 text-[12.5px] font-semibold text-white disabled:opacity-50 transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97]">
                  {busy === `${request.id}:paid` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Выплачено {rub(request.amount)}
                </button>
                <button type="button" disabled={busy !== null} onClick={() => { setDeclining(request.id); setReason(""); }} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 px-3 text-[12.5px] text-white/75 hover:bg-white/[0.06]">
                  <X className="h-3.5 w-3.5" /> Отклонить
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {history.length ? (
        <details className="group mt-3">
          <summary className="cursor-pointer list-none text-[12.5px] text-white/55 hover:text-white">
            <span className="group-open:hidden">История заявок ({history.length}) ↓</span>
            <span className="hidden group-open:inline">Скрыть историю ↑</span>
          </summary>
          <ul className="mt-2 grid gap-1.5">
            {history.map((request) => (
              <li key={request.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 rounded-xl bg-white/[0.03] px-3 py-2 text-[13px]">
                <span className="min-w-0 break-words text-white/85">{request.name} · <span className="text-white/45">{PAYOUT_METHOD_LABELS[request.method].toLowerCase()}</span></span>
                <span className="text-right font-semibold text-white tabular-nums">{rub(request.amount)}</span>
                <span className="flex flex-wrap items-center gap-2 text-[12px] text-white/45">
                  <StatusChip status={request.status} /> {formatDate(request.decidedAt ?? request.createdAt)} · {quarters(request)}
                </span>
                <span />
                {request.note ? <span className="col-span-2 text-[12px] text-white/50">«{request.note}»</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/** The artist's side: what can be withdrawn now, the form, and his requests. */
export function ArtistPayoutRequestCard({ brandName, available, requests }: { brandName: string; available: number; requests: PayoutRequestRow[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [method, setMethod] = React.useState<PayoutMethodId>("card");
  const [details, setDetails] = React.useState("");
  const [comment, setComment] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const pending = requests.filter((request) => request.status === "pending");
  const hint: Record<PayoutMethodId, string> = {
    card: "Номер карты, банк и имя получателя, например «2200 0000 0000 0000, Т-Банк, Иван Северов»",
    sbp: "Телефон, банк и имя получателя, например «+7 900 000-00-00, Сбер, Иван Северов»",
    account: "Банк, номер счёта, БИК или SWIFT и получатель",
    other: "Как вам удобно получить деньги — лейбл увидит этот текст"
  };

  async function send(body: Record<string, unknown>, key: string, ok: string) {
    setBusy(key);
    setMessage(null);
    const result = await call("/api/label/payout-request", "POST", body);
    setBusy(null);
    if (!result.ok) return setMessage({ tone: "error", text: errorText(result.data, "Не удалось отправить.") });
    setMessage({ tone: "ok", text: ok });
    setOpen(false);
    setDetails("");
    setComment("");
    router.refresh();
  }

  if (!available && !requests.length) return null;
  return (
    <section className="rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-5 sm:p-7">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <h2 className="text-[18px] font-semibold text-white">Вывод денег</h2>
          <p className="mt-1 text-[13px] text-white/50">Попросите выплату у {brandName}: укажите, куда перевести. Лейбл переводит сам и отмечает выплату — вы получите письмо.</p>
        </div>
        <div className="sm:text-right">
          <div className="text-[12px] uppercase tracking-[0.14em] text-white/45">Можно вывести</div>
          <div className="text-[24px] font-semibold text-white tabular-nums">{rub(available)}</div>
        </div>
      </div>
      {message ? <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div> : null}
      {available > 0 && !open ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-4 inline-flex h-11 items-center gap-2 rounded-2xl bg-[var(--ux-accent)] px-4 text-[14px] font-semibold text-white transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97]">
          <Wallet className="h-4 w-4" /> Запросить выплату {rub(available)}
        </button>
      ) : null}
      {available === 0 && pending.length ? <p className="mt-3 text-[13px] text-white/55">Всё начисленное уже в заявке — ждём ответа лейбла.</p> : null}
      {open ? (
        <div className="mt-4 grid gap-3 rounded-2xl bg-black/20 p-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(Object.keys(PAYOUT_METHOD_LABELS) as PayoutMethodId[]).map((id) => (
              <button key={id} type="button" onClick={() => setMethod(id)} aria-pressed={method === id} className={`min-h-10 rounded-xl px-3 py-2 text-[12.5px] ${method === id ? "font-semibold bg-white/[0.1] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]" : "bg-white/[0.05] text-white/75 hover:bg-white/[0.08]"}`}>
                {PAYOUT_METHOD_LABELS[id]}
              </button>
            ))}
          </div>
          <textarea value={details} onChange={(event) => setDetails(event.target.value)} rows={3} placeholder={hint[method]} aria-label="Реквизиты" className={`${textareaClass} min-h-[84px]`} />
          <input value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Комментарий для лейбла (необязательно)" aria-label="Комментарий" className={`${inputClass} h-11`} />
          <p className="text-[12px] text-white/45">Реквизиты увидит только {brandName}. В заявку попадут все невыплаченные кварталы — {rub(available)}.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy !== null || details.trim().length < 6} onClick={() => void send({ action: "create", method, details, comment }, "create", "Заявка отправлена. Лейбл получил письмо — ответ придёт вам на почту.")} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--ux-accent)] px-4 text-[13px] font-semibold text-white disabled:opacity-50 transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97]">
              {busy === "create" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Отправить заявку
            </button>
            <button type="button" onClick={() => setOpen(false)} className="inline-flex h-10 items-center rounded-xl border border-white/10 px-4 text-[13px] text-white/75 hover:bg-white/[0.06]">Отмена</button>
          </div>
        </div>
      ) : null}
      {requests.length ? (
        <ul className="mt-4 grid gap-2">
          {requests.map((request) => (
            <li key={request.id} className="rounded-2xl border border-white/[0.06] bg-black/15 p-3 text-[13.5px]">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1">
                <span className="min-w-0">
                  <span className="block font-semibold text-white">Заявка от {formatDate(request.createdAt)}</span>
                  <span className="block break-words text-[12px] text-white/45">{PAYOUT_METHOD_LABELS[request.method]} · {quarters(request)}</span>
                </span>
                <span className="text-right font-semibold text-white tabular-nums">{rub(request.amount)}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-white/45">
                <StatusChip status={request.status} />
                {request.decidedAt ? <span>{formatDate(request.decidedAt)}</span> : null}
                {request.status === "pending" ? (
                  <button type="button" disabled={busy !== null} onClick={() => void send({ action: "cancel", requestId: request.id }, `cancel:${request.id}`, "Заявка отозвана.")} className="text-white/55 underline underline-offset-4 hover:text-white">
                    {busy === `cancel:${request.id}` ? "отзываем…" : "отозвать"}
                  </button>
                ) : null}
              </div>
              {request.note ? <p className="mt-1.5 text-[12.5px] text-white/55">{request.status === "declined" ? "Причина" : "Комментарий"} лейбла: «{request.note}»</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

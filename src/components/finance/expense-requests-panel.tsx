"use client";

import * as React from "react";
import { ListChecks, Loader2, Plus, X } from "lucide-react";
import { createPortal } from "react-dom";

import { PageSection } from "@/components/layout/dashboard-shell";
import { useSecurityCode } from "@/components/security/security-code-dialog";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, type ExpenseCategory, type ExpenseLineView } from "@/lib/artist-expenses-shared";
import { formatRubCurrency } from "@/lib/currency-format";
import {
  EXPENSE_RECEIPT_LABEL,
  EXPENSE_REQUEST_HINT,
  EXPENSE_REQUEST_STATUS_LABEL,
  effectiveReceiptState,
  type ExpenseAllowance,
  type ExpenseRequest
} from "@/lib/expense-requests-shared";
import { cn } from "@/lib/utils";

type View = {
  requests: ExpenseRequest[];
  allowance: ExpenseAllowance;
  owed: number;
  /** What is still to be withheld, expense by expense. */
  waiting: ExpenseLineView[];
  leftByRequest: Record<string, number>;
};

const STEPS = [
  { title: "Вы подаёте заявку", text: "Пишете, на что нужны деньги и сколько. Мы смотрим её и отвечаем." },
  { title: "Мы переводим деньги", text: "По СБП на ваш счёт. Чек появится в «Моих заявках»." },
  { title: "Сумма удерживается", text: "Из ближайшего отчёта. Если начислений не хватит, остаток перейдёт на следующий квартал." }
];

const BANKS = ["Сбербанк", "Т-Банк", "Альфа-Банк", "ВТБ", "Озон Банк", "Райффайзенбанк", "Газпромбанк"];
const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" });

const statusTone: Record<ExpenseRequest["status"], string> = {
  pending: "bg-white/[0.05] text-white/85",
  approved: "bg-emerald-400/[0.12] text-emerald-200",
  rejected: "bg-rose-400/[0.12] text-rose-200",
  withdrawn: "bg-white/[0.06] text-white/60"
};

const field = "h-11 w-full rounded-xl border border-white/[0.1] bg-black/30 px-3.5 text-[14px] text-white outline-none transition-colors placeholder:text-white/50 focus:border-[#7b61ff]/70";

/**
 * «Расходы» in the wallet: the artist asks us to pay for a beat, a mix, an ad…; once we pay it by
 * SBP the sum is withheld from his next agreed reports and shows in the act.
 */
export function ExpenseRequestsPanel({ defaultRecipientName }: { defaultRecipientName: string }) {
  const [view, setView] = React.useState<View | null>(null);
  const [formOpen, setFormOpen] = React.useState(false);
  const [requestsOpen, setRequestsOpen] = React.useState(false);
  const [category, setCategory] = React.useState<ExpenseCategory>("licenses");
  const [amount, setAmount] = React.useState("");
  const [purpose, setPurpose] = React.useState("");
  const recipientName = defaultRecipientName;
  const [phone, setPhone] = React.useState("");
  const [bank, setBank] = React.useState(BANKS[0]);
  const [otherBank, setOtherBank] = React.useState("");
  const [consent, setConsent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const securityCode = useSecurityCode();

  const load = React.useCallback(async () => {
    const response = await fetch("/api/finance/expense-requests");
    const payload = (await response.json().catch(() => null)) as View | null;
    if (response.ok && payload) setView(payload);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = JSON.stringify({ category, amount, purpose, phone, bankName: bank === "Другой" ? otherBank : bank, consent });
      const response = await securityCode.guard(() => fetch("/api/finance/expense-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body }));
      const payload = (await response.json().catch(() => null)) as (View & { error?: string }) | null;
      if (!response.ok || !payload?.requests) throw new Error(payload?.error ?? "Не удалось отправить заявку.");
      setView(payload);
      setFormOpen(false);
      setAmount("");
      setPurpose("");
      setConsent(false);
      setNotice("Заявка отправлена. Мы посмотрим её и напишем вам о решении.");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Не удалось отправить заявку.");
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (id: string) => {
    setBusy(true);
    try {
      const response = await fetch(`/api/finance/expense-requests?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const payload = (await response.json().catch(() => null)) as View | null;
      if (response.ok && payload) setView(payload);
    } finally {
      setBusy(false);
    }
  };

  const answer = async (id: string, received: boolean, note: string): Promise<string | null> => {
    setBusy(true);
    try {
      const response = await fetch("/api/finance/expense-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: id, received, note })
      });
      const payload = (await response.json().catch(() => null)) as (View & { error?: string }) | null;
      if (!response.ok || !payload?.requests) return payload?.error ?? "Не удалось сохранить ответ.";
      setView(payload);
      return null;
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageSection className="mt-4">
      {securityCode.dialog}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-[560px]">
          <h2 className="text-[20px] font-semibold text-white">Оплата расходов</h2>
          <p className="mt-1.5 text-[14px] leading-relaxed text-white/60">
            Оплатим бит, сведение, клип или рекламу сейчас, а потом удержим ровно ту же сумму из ваших следующих начислений.
          </p>
        </div>
        {view && view.owed > 0 ? (
          <div className="sm:text-right">
            <p className="text-[13px] text-white/60">Осталось удержать</p>
            <p className="mt-0.5 text-[20px] font-semibold text-white tabular-nums">{formatRubCurrency(view.owed)}</p>
          </div>
        ) : null}
      </div>

      {!formOpen ? (
        <ol className="icm-step-list mt-5 grid gap-4 border-y border-white/[0.07] py-4 sm:grid-cols-3 sm:gap-6">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-3">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/[0.08] text-[13px] font-semibold text-white/85 tabular-nums">{index + 1}</span>
              <span>
                <span className="block text-[14px] font-medium leading-7 text-white">{step.title}</span>
                <span className="block text-[13px] leading-[1.45] text-white/60">{step.text}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : null}

      {notice ? <p className="mt-4 rounded-xl bg-white/[0.05] px-4 py-3 text-[14px] text-white/85">{notice}</p> : null}

      {!formOpen ? (
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setFormOpen(true);
              setNotice(null);
            }}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#7b61ff] px-4 text-[14px] font-semibold text-white transition-[transform,background-color] duration-150 ease-out hover:bg-[#8a73ff] active:scale-[0.97]"
          >
            <Plus className="h-4 w-4" /> Новая заявка
          </button>
          <MyRequestsButton requests={view?.requests ?? null} onOpen={() => setRequestsOpen(true)} />
        </div>
      ) : (
        <form onSubmit={submit} className="icm-step-list mt-5 border-t border-white/[0.07] pt-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[16px] font-semibold text-white">Новая заявка</h3>
            <button type="button" onClick={() => setFormOpen(false)} aria-label="Закрыть" className="rounded-lg p-1.5 text-white/60 hover:bg-white/[0.06] hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>

          <StepTitle number={1} title="На что нужны деньги" />
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {EXPENSE_CATEGORIES.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={category === item}
                onClick={() => setCategory(item)}
                className={cn(
                  "rounded-xl border px-3.5 py-2.5 text-left transition-colors",
                  category === item ? "border-[#7b61ff]/70 bg-[#7b61ff]/12" : "border-white/[0.09] hover:border-white/20"
                )}
              >
                <span className="block text-[13.5px] font-semibold text-white">{EXPENSE_CATEGORY_LABEL[item].replace(/^Расходы (на )?/u, "").replace(/^./u, (c) => c.toUpperCase())}</span>
                <span className="mt-0.5 block text-[12px] text-white/60">{EXPENSE_REQUEST_HINT[item]}</span>
              </button>
            ))}
          </div>

          <StepTitle number={2} title="Сколько и за что" />
          {view ? <AllowanceNote allowance={view.allowance} amount={amount} onPick={(value) => setAmount(String(value))} /> : null}

          <div className="mt-4 grid gap-3 sm:grid-cols-[200px_minmax(0,1fr)]">
            <label className="block">
              <span className="text-[13px] font-medium text-white/60">Сумма, ₽</span>
              <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="1 000" className={cn(field, "mt-1.5")} />
            </label>
            <label className="block">
              <span className="text-[13px] font-medium text-white/60">Подробно, на что</span>
              <input value={purpose} onChange={(event) => setPurpose(event.target.value)} maxLength={500} placeholder="Покупка бита у битмейкера Ivan Beats для трека «Лёд»" className={cn(field, "mt-1.5")} />
            </label>
          </div>

          <StepTitle number={3} title="Куда перевести по СБП" />
          <p className="mt-1.5 text-[13px] leading-relaxed text-white/60">
            Только на счёт, открытый на ваше имя по договору. Перед переводом сверяем имя, которое показывает банк.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className={cn(field, "flex items-center text-white/75")} title="Имя из лицензионного договора">
              {recipientName || "ФИО из договора"}
            </div>
            <input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" placeholder="+7 900 000-00-00" className={field} />
            <select value={bank} onChange={(event) => setBank(event.target.value)} className={field}>
              {[...BANKS, "Другой"].map((item) => (
                <option key={item} value={item}>
                  {item === "Другой" ? "Другой банк" : item}
                </option>
              ))}
            </select>
          </div>
          {bank === "Другой" ? <input value={otherBank} onChange={(event) => setOtherBank(event.target.value)} placeholder="Название банка" className={cn(field, "mt-3 sm:max-w-[360px]")} /> : null}

          {view ? <WithholdingSummary amount={amount} owed={view.owed} average={view.allowance.average} /> : null}

          <label className="mt-4 flex cursor-pointer items-start gap-3 text-[13.5px] leading-relaxed text-white/70">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-1 h-4 w-4 accent-[#7b61ff]" />
            <span>Согласен, что после оплаты эта сумма будет удержана из моих будущих начислений по отчётам. Если начислений не хватит, остаток перейдёт на следующие кварталы.</span>
          </label>

          {error ? <p className="mt-3 text-[13.5px] text-rose-300">{error}</p> : null}
          <button
            type="submit"
            disabled={busy || !consent}
            className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-[#7b61ff] px-5 text-[14px] font-semibold text-white transition-[transform,background-color] duration-150 ease-out hover:bg-[#8a73ff] active:scale-[0.97] disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Отправить заявку
          </button>
        </form>
      )}

      {view && view.waiting.length > 0 ? (
        <div className="mt-6">
          <h3 className="text-[15px] font-semibold text-white">Удержим из следующих отчётов</h3>
          <div className="mt-2 divide-y divide-white/[0.07] border-t border-white/[0.07]">
            {view.waiting.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 py-3 text-[14px]">
                <div className="min-w-0">
                  <p className="font-medium text-white">
                    {item.title}
                    {item.kind ? ` · ${item.kind}` : ""}
                  </p>
                  {item.note ? <p className="mt-0.5 break-words text-[13px] text-white/70">{item.note}</p> : null}
                  {item.date ? <p className="mt-0.5 text-[12.5px] text-white/55">от {dateFormat.format(new Date(item.date))}</p> : null}
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p className="font-semibold text-white">{formatRubCurrency(item.left)}</p>
                  {item.left < item.amount ? <p className="mt-0.5 text-[12.5px] text-white/55">из {formatRubCurrency(item.amount)}</p> : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {requestsOpen && view ? (
        <RequestsDialog requests={view.requests} leftByRequest={view.leftByRequest} busy={busy} onWithdraw={(id) => void withdraw(id)} onAnswer={answer} onClose={() => setRequestsOpen(false)} />
      ) : null}
    </PageSection>
  );
}

function StepTitle({ number, title }: { number: number; title: string }) {
  return (
    <p className="mt-6 flex items-center gap-2.5 text-[15px] font-medium text-white">
      <span className="grid h-6 w-6 place-items-center rounded-full bg-white/[0.08] text-[12.5px] font-semibold text-white/85 tabular-nums">{number}</span>
      {title}
    </p>
  );
}

const parseAmount = (value: string) => Number(value.replace(/\s/gu, "").replace(",", "."));

/** What exactly comes back and from where, with the artist's own numbers, before he agrees. */
function WithholdingSummary({ amount, owed, average }: { amount: string; owed: number; average: number }) {
  const asked = parseAmount(amount);
  if (!Number.isFinite(asked) || asked <= 0) return null;
  const total = asked + owed;
  const quarters = average > 0 ? Math.ceil(total / average) : null;
  return (
    <div className="mt-6 rounded-xl bg-white/[0.04] px-4 py-3.5">
      <p className="text-[15px] font-medium text-white">Как это удержится</p>
      <dl className="mt-2.5 grid gap-x-8 gap-y-2 text-[13.5px] sm:grid-cols-3">
        <div>
          <dt className="text-white/55">Получите на счёт</dt>
          <dd className="mt-0.5 font-semibold text-white tabular-nums">{formatRubCurrency(asked)}</dd>
        </div>
        <div>
          <dt className="text-white/55">{owed > 0 ? "Всего удержим вместе с прошлыми" : "Удержим из начислений"}</dt>
          <dd className="mt-0.5 font-semibold text-white tabular-nums">{formatRubCurrency(total)}</dd>
        </div>
        <div>
          <dt className="text-white/55">Примерный срок</dt>
          <dd className="mt-0.5 font-semibold text-white">{quarters === null ? "Когда появятся начисления" : quarters === 1 ? "Один квартал" : `Кварталов: ${quarters}`}</dd>
        </div>
      </dl>
      <p className="mt-2.5 text-[13px] leading-relaxed text-white/55">Пока сумма не удержана полностью, начисления сначала идут на неё. В акте к отчёту это отдельная строка.</p>
    </div>
  );
}

/** The sum we would likely pay, from the artist's last two quarters, and how his request compares. */
function AllowanceNote({ allowance, amount, onPick }: { allowance: ExpenseAllowance; amount: string; onPick: (value: number) => void }) {
  const asked = parseAmount(amount);
  const over = Number.isFinite(asked) && asked > 0 && asked > allowance.recommended;
  const basis = allowance.quarters.length
    ? `Средний доход за ${allowance.quarters.length === 1 ? "последний квартал" : "последние два квартала"}: ${formatRubCurrency(allowance.average)}${allowance.owed > 0 ? `, уже к удержанию ${formatRubCurrency(allowance.owed)}` : ""}.`
    : "У вас пока нет отчётов о начислениях.";

  if (allowance.level === "none") {
    return (
      <div className="mt-3 rounded-xl border border-amber-400/60 bg-[#40300a] px-4 py-3">
        <p className="text-[14px] font-medium text-amber-200">Рекомендованную сумму посчитать не из чего</p>
        <p className="mt-1 text-[13px] leading-relaxed text-white/80">
          {basis} {allowance.quarters.length ? "Исходя из ваших начислений, рекомендованная сумма очень низкая" : "Мы смотрим на доход с релизов за последние кварталы"} — у такой заявки высокий шанс отказа. Подать её всё равно можно.
        </p>
      </div>
    );
  }

  // Green: there is enough income to count from. Yellow: it is still too small, the request may be refused.
  const enough = allowance.level === "ok";
  return (
    <div className={`mt-3 rounded-xl border px-4 py-3 ${enough ? "border-emerald-400/50 bg-[#0d3323]" : "border-amber-400/60 bg-[#40300a]"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[13px] text-white/80">Рекомендованная сумма</p>
          <p className={`text-[20px] font-semibold tabular-nums ${enough ? "text-emerald-300" : "text-amber-200"}`}>до {formatRubCurrency(allowance.recommended)}</p>
        </div>
        <button type="button" onClick={() => onPick(allowance.recommended)} className="h-9 rounded-lg border border-white/[0.14] px-3 text-[13px] font-semibold text-white/80 hover:bg-white/[0.06]">
          Подставить
        </button>
      </div>
      <p className="mt-1.5 text-[13px] leading-relaxed text-white/80">
        {basis} Это примерно столько, сколько удержится из одного квартала.
        {allowance.level === "low" ? " Доход пока небольшой, поэтому заявку могут не одобрить." : ""}
      </p>
      {over ? <p className="mt-1.5 text-[13px] font-medium text-white/85">Сумма больше рекомендованной — шанс отказа выше, а удержание растянется на несколько кварталов.</p> : null}
    </div>
  );
}

function MyRequestsButton({ requests, onOpen }: { requests: ExpenseRequest[] | null; onOpen: () => void }) {
  const pending = requests?.filter((item) => item.status === "pending").length ?? 0;
  const toConfirm = requests?.filter((item) => effectiveReceiptState(item.receipt) === "waiting").length ?? 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!requests}
      className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/[0.12] px-4 text-[14px] font-semibold text-white/85 transition-[background-color,transform] duration-150 ease-out hover:bg-white/[0.06] active:scale-[0.97] disabled:opacity-50"
    >
      <ListChecks className="h-4 w-4" /> Мои заявки
      {requests?.length ? <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[12px] tabular-nums text-white/70">{requests.length}</span> : null}
      {pending ? <span className="rounded-full bg-white/[0.05] px-2 py-0.5 text-[12px] text-white/85">{pending} на рассмотрении</span> : null}
      {toConfirm ? <span className="rounded-full bg-violet-400/20 px-2 py-0.5 text-[12px] text-violet-100">подтвердите получение</span> : null}
    </button>
  );
}

type RequestTab = "all" | ExpenseRequest["status"];
const REQUEST_TABS: Array<{ id: RequestTab; label: string }> = [
  { id: "all", label: "Все" },
  { id: "pending", label: EXPENSE_REQUEST_STATUS_LABEL.pending },
  { id: "approved", label: EXPENSE_REQUEST_STATUS_LABEL.approved },
  { id: "rejected", label: EXPENSE_REQUEST_STATUS_LABEL.rejected },
  { id: "withdrawn", label: EXPENSE_REQUEST_STATUS_LABEL.withdrawn }
];

/** The artist's requests in a window, by status, instead of a list that grows down the page. */
function RequestsDialog({
  requests,
  leftByRequest,
  busy,
  onWithdraw,
  onAnswer,
  onClose
}: {
  requests: ExpenseRequest[];
  leftByRequest: Record<string, number>;
  busy: boolean;
  onWithdraw: (id: string) => void;
  onAnswer: (id: string, received: boolean, note: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [tab, setTab] = React.useState<RequestTab>("all");
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  const count = (id: RequestTab) => (id === "all" ? requests.length : requests.filter((item) => item.status === id).length);
  const shown = tab === "all" ? requests : requests.filter((item) => item.status === tab);

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-6" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Мои заявки" className="flex max-h-[88vh] w-full max-w-[680px] flex-col rounded-t-2xl border border-white/[0.1] bg-[#151516] shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
          <h2 className="text-[18px] font-semibold text-white">Мои заявки</h2>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="rounded-lg p-1.5 text-white/55 hover:bg-white/[0.06] hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex gap-1.5 overflow-x-auto px-5 pb-3">
          {REQUEST_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold transition-colors",
                tab === item.id ? "bg-white text-[#151516]" : "bg-white/[0.05] text-white/65 hover:bg-white/[0.09]"
              )}
            >
              {item.label}
              <span className={cn("tabular-nums", tab === item.id ? "text-[#151516]/55" : "text-white/50")}>{count(item.id)}</span>
            </button>
          ))}
        </div>
        <div className="min-h-[160px] space-y-2 overflow-y-auto border-t border-white/[0.06] px-5 py-4">
          {shown.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-6 text-center text-[14px] text-white/60">{requests.length ? "Здесь пусто." : "Заявок пока нет."}</p>
          ) : (
            shown.map((request) => (
              <div key={request.id} className="rounded-xl border border-white/[0.08] px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-white">
                      Заявка № {request.number} · {EXPENSE_CATEGORY_LABEL[request.category]} · {formatRubCurrency(request.amount)}
                    </p>
                    <p className="mt-0.5 text-[12.5px] text-white/60">
                      {dateFormat.format(new Date(request.createdAt))} · {request.purpose}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={cn("rounded-full px-2.5 py-1 text-[12px] font-semibold", statusTone[request.status])}>{EXPENSE_REQUEST_STATUS_LABEL[request.status]}</span>
                    {request.status === "pending" ? (
                      <button type="button" disabled={busy} onClick={() => onWithdraw(request.id)} className="rounded-lg px-2 py-1 text-[12.5px] font-semibold text-white/55 hover:bg-white/[0.06] hover:text-white">
                        Отозвать
                      </button>
                    ) : null}
                  </div>
                </div>
                {request.status === "rejected" && request.rejectionReason ? <p className="mt-2 text-[13px] text-rose-200/90">Причина: {request.rejectionReason}</p> : null}
                {request.status === "approved" ? (
                  <>
                    <p className="mt-2 text-[13px] text-white/55">
                      Переведено по СБП на {request.phone} ({request.bankName}){request.payment ? `, получатель в банке — ${request.payment.bankShownName}, операция № ${request.payment.operationId}` : ""}.{" "}
                      {leftByRequest[request.id] > 0 ? `Осталось удержать из отчётов ${formatRubCurrency(leftByRequest[request.id])} из ${formatRubCurrency(request.amount)}.` : "Удержано из начислений полностью."}
                    </p>
                    {request.payment ? (
                      <a href={`/api/finance/expense-requests/receipt?requestId=${encodeURIComponent(request.id)}`} target="_blank" rel="noreferrer" className="mt-1.5 inline-block text-[13px] font-semibold text-violet-200 underline-offset-2 hover:underline">
                        Чек об оплате
                      </a>
                    ) : null}
                    <ReceiptAnswer request={request} busy={busy} onAnswer={onAnswer} />
                  </>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

const dayFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "Europe/Moscow" });

/** «Деньги пришли?» under a paid request; after the deadline silence counts as received. */
function ReceiptAnswer({ request, busy, onAnswer }: { request: ExpenseRequest; busy: boolean; onAnswer: (id: string, received: boolean, note: string) => Promise<string | null> }) {
  const [disputing, setDisputing] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const state = effectiveReceiptState(request.receipt);
  if (!state || !request.receipt) return null;
  const send = async (received: boolean) => {
    const failed = await onAnswer(request.id, received, note);
    setError(failed);
    if (!failed) setDisputing(false);
  };
  if (state !== "waiting") {
    return (
      <p className={cn("mt-2 text-[12.5px]", state === "disputed" ? "text-white/85" : "text-white/60")}>
        {state === "disputed" ? "Вы написали, что деньги не пришли — мы проверяем перевод по чеку и номеру операции." : EXPENSE_RECEIPT_LABEL[state]}
        {state === "resolved" && request.receipt.note ? ` ${request.receipt.note.split("Ответ: ").pop()}` : ""}
      </p>
    );
  }
  return (
    <div className="mt-3 rounded-xl border border-violet-300/20 bg-violet-400/[0.06] px-3.5 py-3">
      <p className="text-[13.5px] font-semibold text-white">Деньги пришли?</p>
      <p className="mt-0.5 text-[12.5px] text-white/55">Ответьте до {dayFormat.format(new Date(request.receipt.confirmBy))}. Если не ответить, перевод считается полученным.</p>
      {disputing ? (
        <div className="mt-2.5 space-y-2">
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={400}
            rows={2}
            placeholder="Что видно в банке: перевода нет в истории, пришла другая сумма…"
            className="w-full rounded-xl border border-white/[0.1] bg-black/30 px-3 py-2 text-[13.5px] text-white outline-none placeholder:text-white/50"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void send(false)} className="h-9 rounded-xl bg-[#7b61ff] px-3.5 text-[13px] font-semibold text-white disabled:opacity-50">
              Отправить
            </button>
            <button type="button" onClick={() => setDisputing(false)} className="h-9 rounded-xl border border-white/[0.12] px-3.5 text-[13px] font-semibold text-white/70">
              Отмена
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => void send(true)} className="h-9 rounded-xl bg-white px-3.5 text-[13px] font-semibold text-[#151516] disabled:opacity-50">
            Получил
          </button>
          <button type="button" disabled={busy} onClick={() => setDisputing(true)} className="h-9 rounded-xl border border-white/[0.14] px-3.5 text-[13px] font-semibold text-white/80 hover:bg-white/[0.06]">
            Не пришло
          </button>
        </div>
      )}
      {error ? <p className="mt-2 text-[12.5px] text-rose-300">{error}</p> : null}
    </div>
  );
}

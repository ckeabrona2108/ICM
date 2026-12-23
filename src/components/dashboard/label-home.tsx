"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, Download, FileText, Loader2, Mail, Music2, Plus, RotateCcw, Wallet } from "lucide-react";

import { ArtistPayoutRequestCard, type PayoutRequestRow } from "@/components/dashboard/partner-platform-payout-requests-ui";
import { PayoutBreakdownView, SplitEditor, type BreakdownLine, type SplitView } from "@/components/dashboard/partner-platform-splits";

type ReleaseState = "awaiting_payment" | "review" | "returned" | "sent";

export interface LabelReleaseRow {
  id: string;
  title: string;
  performer: string | null;
  type: string;
  date: string;
  coverUrl: string | null;
  lifecycle: string | null;
  state: ReleaseState;
  priceRub: number;
  paid: boolean;
  manualClaimAt: string | null;
  returnedReason: string | null;
  submittedAt: string;
}

export interface LabelPayoutRow {
  reportId: string;
  quarterLabel: string;
  role: "owner" | "participant";
  gross: number;
  recouped: number;
  amount: number;
  paidAt: string | null;
  releases: Array<{ title: string; income: number; percent: number }>;
  breakdown: BreakdownLine["breakdown"];
  recoupedItems: BreakdownLine["recoupedItems"];
}

export interface LabelExpensesView {
  items: Array<{ id: string; title: string; amount: number; createdAt: string; status: "pending" | "confirmed" | "declined"; declineReason: string | null; receiptUrl: string | null }>;
  balance: { total: number; recouped: number; left: number } | null;
}

const cardClass = "rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-5 sm:p-7";
const buttonClass =
  "inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-[var(--ux-accent)] px-5 text-[14px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97]";
const ghostClass =
  "inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-white/10 px-4 text-[13.5px] text-white/85 transition hover:bg-white/[0.05] disabled:cursor-not-allowed disabled:opacity-50";

const LIVE = new Set(["approved", "distributed", "dsp_confirmed"]);
const TYPE: Record<string, string> = { single: "Сингл", ep: "EP", album: "Альбом" };

function formatDate(value: string | null): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(value));
}
const rub = (value: number) => `${value.toLocaleString("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ₽`;

/** The path of one release as the artist sees it: four steps, the current one highlighted. */
function timelineOf(row: LabelReleaseRow): { steps: Array<{ label: string; done: boolean; current: boolean }>; note: string | null; tone: "wait" | "action" | "ok" | "bad" } {
  const paidStep = row.priceRub > 0;
  const live = LIVE.has(row.lifecycle ?? "");
  const sent = row.state === "sent";
  const checked = sent;
  const paid = row.paid || row.priceRub === 0;
  const steps = [
    { label: "Отправлен", done: true, current: false },
    ...(paidStep ? [{ label: row.manualClaimAt && !row.paid ? "Ждём подтверждения оплаты" : "Оплачен", done: paid, current: !paid }] : []),
    { label: "Проверен лейблом", done: checked, current: paid && !checked },
    { label: live ? `На площадках с ${formatDate(row.date)}` : "Выход на площадках", done: live, current: checked && !live }
  ];
  if (row.state === "returned") return { steps, note: row.returnedReason ? `Лейбл просит поправить: ${row.returnedReason}` : "Лейбл вернул релиз на правки", tone: "action" };
  if (row.lifecycle === "rejected") return { steps, note: "Площадки не приняли релиз — лейбл свяжется с вами", tone: "bad" };
  if (row.lifecycle === "changes_required") return { steps, note: "Лейбл уточняет детали релиза — ничего делать не нужно", tone: "wait" };
  if (row.state === "awaiting_payment") return { steps, note: row.manualClaimAt ? "Вы отметили оплату — лейбл проверит поступление" : `Чтобы лейбл взял релиз в работу, оплатите выпуск — ${rub(row.priceRub)}`, tone: "action" };
  if (live) return { steps, note: null, tone: "ok" };
  if (sent) return { steps, note: `Готовится к выходу ${formatDate(row.date)}`, tone: "wait" };
  return { steps, note: "Лейбл проверяет обложку, названия и звук — обычно 1–2 дня", tone: "wait" };
}

function Timeline({ row }: { row: LabelReleaseRow }) {
  const { steps } = timelineOf(row);
  return (
    <ol className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-2" aria-label="Статус релиза">
      {steps.map((step, index) => (
        <li key={step.label} className="flex items-center gap-1.5">
          <span
            className={`grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold ${
              step.done ? "bg-emerald-400 text-black" : step.current ? "bg-[var(--ux-accent)] text-white" : "bg-white/[0.08] text-white/40"
            }`}
          >
            {step.done ? <Check className="h-3 w-3" strokeWidth={3} /> : index + 1}
          </span>
          <span className={`text-[12.5px] ${step.done ? "text-white/80" : step.current ? "font-semibold text-white" : "text-white/40"}`}>{step.label}</span>
          {index < steps.length - 1 ? <ChevronRight className="h-3.5 w-3.5 text-white/25" /> : null}
        </li>
      ))}
    </ol>
  );
}

function Step({ index, done, current, title, children }: { index: number; done: boolean; current: boolean; title: string; children?: React.ReactNode }) {
  return (
    <li className={`flex gap-3 rounded-2xl p-3 ${current ? "bg-white/[0.05]" : ""}`}>
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[13px] font-bold ${done ? "bg-emerald-400 text-black" : current ? "bg-[var(--ux-accent)] text-white" : "bg-white/[0.08] text-white/45"}`}>
        {done ? <Check className="h-4 w-4" strokeWidth={3} /> : index}
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <div className={`text-[14.5px] font-semibold ${done ? "text-white/60" : "text-white"}`}>{title}</div>
        {children}
      </div>
    </li>
  );
}

export function LabelHome(props: {
  brandName: string;
  logoUrl: string | null;
  accentColor: string;
  userName: string | null;
  welcomeText: string | null;
  replyTo: string | null;
  open: boolean;
  contract: { title: string; summary: string[]; updatedAt: string } | null;
  signed: boolean;
  signedBefore: boolean;
  signedAt: string | null;
  prices: { single: number; ep: number; album: number };
  cashier: "online" | "manual" | null;
  manualInstructions: string | null;
  releases: LabelReleaseRow[];
  payouts: LabelPayoutRow[];
  expenses: LabelExpensesView;
  splits: Record<string, SplitView[]>;
  /** The label offers an individual share: the artist accepts or declines here. */
  payoutAvailable: number;
  chatUnread: number;
  labelBot: { username: string; linked: boolean } | null;
  payoutRequests: PayoutRequestRow[];
  shareOffer: { share: number | null; current: number; contractShare: number; offeredAt: string } | null;
  justSent: string | null;
  paymentReturn: boolean;
}) {
  const router = useRouter();
  const [signedName, setSignedName] = React.useState("");
  const [agree, setAgree] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");

  async function post(url: string, body: unknown): Promise<Record<string, unknown> | null> {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const payload = ((await response?.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (!response?.ok) {
      setError(typeof payload.error === "string" ? payload.error : "Не получилось. Попробуйте ещё раз.");
      return null;
    }
    return payload;
  }

  async function sign() {
    setBusy("sign");
    setError("");
    const ok = await post("/api/label/contract", { signedName, agree });
    setBusy(null);
    if (ok) router.refresh();
  }

  async function pay(releaseId: string, manual = false) {
    setBusy(releaseId);
    setError("");
    const payload = await post("/api/label/pay", manual ? { releaseId, manual: true } : { releaseId });
    if (!payload) return setBusy(null);
    if (typeof payload.confirmationUrl === "string") return window.location.assign(payload.confirmationUrl);
    setBusy(null);
    router.refresh();
  }

  const firstName = props.userName?.trim().split(/\s+/u)[0] ?? "";
  const hasReleases = props.releases.length > 0;
  const onboarding = !props.signed || !hasReleases;
  const live = props.releases.filter((row) => LIVE.has(row.lifecycle ?? "")).length;
  const inWork = props.releases.filter((row) => !LIVE.has(row.lifecycle ?? "") && row.lifecycle !== "rejected").length;
  const accrued = props.payouts.reduce((sum, row) => sum + row.amount, 0);
  const paidOut = props.payouts.filter((row) => row.paidAt).reduce((sum, row) => sum + row.amount, 0);
  const justSent = props.justSent ? props.releases.find((row) => row.id === props.justSent) : null;
  const priceLine = (["single", "ep", "album"] as const)
    .map((type) => `${TYPE[type]} — ${props.prices[type] > 0 ? rub(props.prices[type]) : "бесплатно"}`)
    .join(" · ");

  const signForm = props.contract ? (
    <div className="mt-3 grid gap-3">
      <ul className="grid gap-1.5 rounded-2xl border border-white/[0.07] bg-black/20 p-4">
        {props.contract.summary.map((line) => (
          <li key={line} className="flex gap-2 text-[13.5px] text-white/85">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /> {line}
          </li>
        ))}
      </ul>
      <Link href="/dashboard/label/contract" className="inline-flex w-fit items-center gap-1.5 text-[13.5px] text-white/75 underline-offset-4 hover:text-white hover:underline">
        <FileText className="h-4 w-4" /> Читать договор полностью
      </Link>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <input
          value={signedName}
          onChange={(event) => setSignedName(event.target.value)}
          placeholder="Фамилия, имя и отчество"
          autoComplete="name"
          className="h-12 w-full rounded-2xl border-0 bg-white/[0.06] px-4 text-[14.5px] text-white outline-none placeholder:text-white/35 focus:ring-2 focus:ring-white/25"
        />
        <button type="button" onClick={sign} disabled={busy === "sign" || !agree || signedName.trim().split(/\s+/u).length < 2} className={buttonClass}>
          {busy === "sign" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Подписать
        </button>
      </div>
      <label className="flex items-start gap-2.5 text-[13px] text-white/65">
        <input type="checkbox" checked={agree} onChange={(event) => setAgree(event.target.checked)} className="mt-0.5 h-4 w-4 accent-white" />
        Я прочитал договор и согласен. Вписанное имя — моя подпись.
      </label>
    </div>
  ) : (
    <p className="mt-1 text-[13px] text-white/50">Лейбл обновляет договор — загляните чуть позже.</p>
  );

  return (
    <div className="mx-auto grid w-full max-w-[1000px] gap-5 py-6">
      <header className="flex flex-wrap items-center gap-4">
        {props.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- label logos live on any https host
          <img src={props.logoUrl} alt="" className="h-14 w-14 rounded-2xl object-contain" />
        ) : (
          <span className="grid h-14 w-14 place-items-center rounded-2xl text-[22px] font-bold text-white" style={{ background: props.accentColor }}>
            {props.brandName.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-[200px] flex-1">
          <h1 className="text-[26px] font-semibold tracking-tight text-white sm:text-[30px]">{firstName ? `Привет, ${firstName}` : `Добро пожаловать в ${props.brandName}`}</h1>
          <p className="mt-0.5 text-[14px] text-white/55">{props.welcomeText ?? `Ваш кабинет артиста ${props.brandName}: релизы, статусы и начисления в одном месте.`}</p>
        </div>
        {props.signed && props.open ? (
          <Link href="/dashboard/releases/new" className={buttonClass}>
            <Plus className="h-4 w-4" /> Новый релиз
          </Link>
        ) : null}
      </header>

      {!props.open ? (
        <p className="rounded-2xl border border-[color-mix(in_srgb,var(--ux-accent)_40%,transparent)] bg-[color-mix(in_srgb,var(--ux-accent)_12%,transparent)] px-4 py-3 text-[13.5px] text-white/85">Лейбл временно не принимает новые релизы. Ваш каталог и статусы на месте.</p>
      ) : null}
      {error ? <p role="alert" className="rounded-2xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-[13.5px] text-rose-100">{error}</p> : null}
      {justSent ? (
        <p className="rounded-2xl border border-emerald-300/25 bg-emerald-300/[0.08] px-4 py-3 text-[13.5px] text-emerald-100">
          {justSent.state === "awaiting_payment" ? `«${justSent.title}» сохранён. Осталось оплатить выпуск — кнопка ниже.` : `«${justSent.title}» у лейбла на проверке. Мы напишем, когда он ответит.`}
        </p>
      ) : null}
      {props.paymentReturn ? <p className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-[13.5px] text-white/75">Проверяем оплату — статус обновится через минуту.</p> : null}

      {onboarding ? (
        <section className={cardClass}>
          <h2 className="text-[18px] font-semibold text-white">Три шага до первого релиза</h2>
          <ol className="mt-3 grid gap-1">
            <Step index={1} done current={false} title="Аккаунт создан" />
            <Step index={2} done={props.signed} current={!props.signed} title={props.signedBefore && !props.signed ? "Лейбл обновил договор — подпишите новую редакцию" : `Договор с ${props.brandName}`}>
              {!props.signed ? signForm : null}
            </Step>
            <Step index={3} done={hasReleases} current={props.signed && !hasReleases} title="Выпустите первый релиз">
              {props.signed && !hasReleases ? (
                <div className="mt-2 grid gap-2">
                  <p className="text-[13px] text-white/55">Загрузите трек и обложку — лейбл проверит и выпустит на площадках. {priceLine}.</p>
                  <Link href="/dashboard/releases/new" className={`${buttonClass} w-fit`}>
                    <Plus className="h-4 w-4" /> Загрузить релиз
                  </Link>
                </div>
              ) : null}
            </Step>
          </ol>
        </section>
      ) : null}

      {hasReleases ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            ["На площадках", String(live)],
            ["В работе", String(inWork)],
            ["Начислено лейблом", rub(accrued)]
          ].map(([label, value], index) => (
            <div key={label} className={`rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4 ${index === 2 ? "col-span-2 sm:col-span-1" : ""}`}>
              <div className="text-[11px] uppercase tracking-[0.12em] text-white/45 sm:text-[12px]">{label}</div>
              <div className="mt-1 text-[21px] font-semibold text-white sm:text-[24px]">{value}</div>
            </div>
          ))}
        </div>
      ) : null}

      {hasReleases ? (
        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[18px] font-semibold text-white">Мои релизы</h2>
            <span className="text-[12.5px] text-white/45">{priceLine}</span>
          </div>
          <ul className="mt-4 grid gap-3">
            {props.releases.map((row) => {
              const info = timelineOf(row);
              return (
                <li key={row.id} className="rounded-2xl border border-white/[0.06] bg-black/15 p-3.5">
                  <div className="flex flex-wrap items-center gap-3">
                    {row.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- covers come from our storage
                      <img src={row.coverUrl} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                    ) : (
                      <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-white/[0.05]"><Music2 className="h-5 w-5 text-white/40" /></span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-semibold text-white">{row.title}</div>
                      <div className="truncate text-[12.5px] text-white/50">{row.performer ?? ""} · {TYPE[row.type] ?? row.type} · выход {formatDate(row.date)}</div>
                    </div>
                    {row.state === "awaiting_payment" && !row.manualClaimAt && props.cashier === "online" ? (
                      <button type="button" onClick={() => pay(row.id)} disabled={busy === row.id} className={buttonClass}>
                        {busy === row.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />} Оплатить {rub(row.priceRub)}
                      </button>
                    ) : null}
                    {row.state === "returned" ? (
                      <Link href={`/dashboard/releases/${row.id}/edit`} className={ghostClass}>
                        <RotateCcw className="h-4 w-4" /> Исправить и отправить
                      </Link>
                    ) : null}
                  </div>
                  <Timeline row={row} />
                  {info.note ? (
                    <p className={`mt-2 text-[12.5px] ${info.tone === "action" ? "text-white/85" : info.tone === "bad" ? "text-rose-200" : "text-white/50"}`}>{info.note}</p>
                  ) : null}
                  {row.state === "awaiting_payment" && !row.manualClaimAt && props.cashier === "manual" ? (
                    <div className="mt-3 grid gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3">
                      <p className="whitespace-pre-wrap break-words text-[13px] text-white/80"><LinkifiedText text={props.manualInstructions ?? ""} /></p>
                      <button type="button" onClick={() => pay(row.id, true)} disabled={busy === row.id} className={`${buttonClass} w-fit`}>
                        {busy === row.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Я оплатил {rub(row.priceRub)}
                      </button>
                    </div>
                  ) : null}
                  {row.state !== "returned" ? (
                    <details className="mt-3 rounded-2xl border border-white/[0.05] bg-white/[0.02] px-3 py-2">
                      <summary className="cursor-pointer text-[12.5px] text-white/65">
                        Участники релиза{props.splits[row.id]?.length ? ` · ${props.splits[row.id].length}` : " — битмейкер, фит, соавтор"}
                      </summary>
                      <div className="mt-3">
                        <SplitEditor releaseId={row.id} ownerName={props.userName ?? "Вы"} initial={props.splits[row.id] ?? []} endpoint="/api/label/splits" />
                      </div>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {props.payouts.length ? (
        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[18px] font-semibold text-white">Начисления</h2>
            <span className="text-[12.5px] text-white/45">Выплачено {rub(paidOut)} из {rub(accrued)}</span>
          </div>
          <p className="mt-1 text-[13px] text-white/50">Ваша доля дохода по отчётам площадок. Выплачивает лейбл по договору.</p>
          <ul className="mt-4 grid gap-2">
            {props.payouts.map((row) => (
              <li key={`${row.reportId}:${row.role}`} className="rounded-2xl border border-white/[0.06] bg-black/15 p-3 text-[13.5px]">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <span className="min-w-0">
                    <span className="block font-semibold text-white">{row.quarterLabel}</span>
                    <span className="block break-words text-[12.5px] text-white/45">
                      {row.role === "participant" ? "Участие: " : ""}
                      {row.releases.map((release) => (release.percent < 100 ? `${release.title} (${release.percent}%)` : release.title)).join(", ")}
                    </span>
                    {row.recouped > 0 ? <span className="block text-[12px] text-white/85/75">удержано {rub(row.recouped)} в счёт расходов лейбла</span> : null}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:justify-end">
                    <span className="min-w-[90px] text-[15px] font-semibold text-white tabular-nums sm:text-right">{rub(row.amount)}</span>
                    <span className={`inline-flex h-8 w-[124px] items-center justify-center rounded-full text-[12px] tabular-nums ${row.paidAt ? "bg-emerald-400/15 text-emerald-200" : "bg-white/[0.06] text-white/60"}`}>
                      {row.paidAt ? `выплачено ${new Date(row.paidAt).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}` : "ждёт выплаты"}
                    </span>
                    <a href={`/api/label/statement?reportId=${encodeURIComponent(row.reportId)}&role=${row.role}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/10 px-2.5 text-[12px] text-white/75 hover:bg-white/[0.06]">
                      <Download className="h-3.5 w-3.5" /> PDF
                    </a>
                  </span>
                </div>
                <details className="group mt-2">
                  <summary className="cursor-pointer list-none text-[12.5px] text-white/55 hover:text-white">
                    <span className="group-open:hidden">Как посчитано ↓</span>
                    <span className="hidden group-open:inline">Скрыть расчёт ↑</span>
                  </summary>
                  <div className="mt-2">
                    <PayoutBreakdownView line={row} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {props.labelBot ? <LabelBotCard brandName={props.brandName} bot={props.labelBot} /> : null}

      <ArtistPayoutRequestCard brandName={props.brandName} available={props.payoutAvailable} requests={props.payoutRequests} />

      {props.shareOffer ? <ShareOfferCard brandName={props.brandName} offer={props.shareOffer} /> : null}

      {props.expenses.items.length ? <ExpensesCard expenses={props.expenses} /> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        {props.signed && props.contract ? (
          <Link href="/dashboard/label/contract" className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4 hover:bg-white/[0.05]">
            <FileText className="h-5 w-5 text-white/60" />
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold text-white">{props.contract.title}</span>
              <span className="block text-[12.5px] text-white/50">Подписан {formatDate(props.signedAt)}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-white/40" />
          </Link>
        ) : null}
        <Link href="/dashboard/label/chat" className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4 hover:bg-white/[0.05]">
          <Mail className="h-5 w-5 text-white/60" />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-[14px] font-semibold text-white">
              Чат с лейблом
              {props.chatUnread ? <span className="rounded-full bg-[var(--ux-accent)] px-1.5 text-[11px] font-semibold text-white">{props.chatUnread}</span> : null}
            </span>
            <span className="block truncate text-[12.5px] text-white/50">{props.chatUnread ? "Новое сообщение от лейбла" : "Вопросы по релизам, договору и выплатам"}</span>
          </span>
          <ChevronRight className="h-4 w-4 text-white/40" />
        </Link>
      </div>
    </div>
  );
}

/** The label's payment text with its links clickable (its own payment page, a bank link). */
function LinkifiedText({ text }: { text: string }) {
  const parts = text.split(/(https:\/\/[^\s]+)/gu);
  return (
    <>
      {parts.map((part, index) =>
        /^https:\/\//u.test(part) ? (
          <a key={index} href={part} target="_blank" rel="noopener noreferrer nofollow" className="text-white underline underline-offset-4">
            {part}
          </a>
        ) : (
          <React.Fragment key={index}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

/** The label proposes another share of income; it applies only after the artist accepts. */
function ShareOfferCard({ brandName, offer }: { brandName: string; offer: { share: number | null; current: number; contractShare: number; offeredAt: string } }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<"accept" | "decline" | null>(null);
  const [error, setError] = React.useState("");
  const next = offer.share ?? offer.contractShare;
  async function decide(decision: "accept" | "decline") {
    setBusy(decision);
    setError("");
    const response = await fetch("/api/label/share", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision }) }).catch(() => null);
    const payload = ((await response?.json().catch(() => null)) ?? {}) as { error?: string };
    setBusy(null);
    if (!response?.ok) return setError(payload.error ?? "Не получилось. Попробуйте ещё раз.");
    router.refresh();
  }
  return (
    <section className={`${cardClass} border-[color-mix(in_srgb,var(--ux-accent)_35%,transparent)]`}>
      <h2 className="text-[18px] font-semibold text-white">{brandName} предлагает изменить вашу долю</h2>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-[15px] tabular-nums">
        <span className="rounded-xl bg-white/[0.05] px-3 py-2 text-white/70">Сейчас {offer.current}%</span>
        <span className="text-white/40">→</span>
        <span className={`rounded-xl px-3 py-2 font-semibold ${next >= offer.current ? "bg-emerald-400/15 text-emerald-200" : "bg-[color-mix(in_srgb,var(--ux-accent)_20%,transparent)] text-white/85"}`}>
          {next}%{offer.share === null ? " — как в договоре" : ""}
        </span>
      </div>
      <p className="mt-3 text-[13px] text-white/50">
        Это изменение условий договора. Примете — новая доля будет действовать для отчётов, которые придут после этого. Откажетесь — всё останется как сейчас. Предложение от {formatDate(offer.offeredAt)}.
      </p>
      {error ? <p className="mt-2 text-[13px] text-rose-300">{error}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy !== null} onClick={() => void decide("accept")} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--ux-accent)] px-4 text-[13px] font-semibold text-white disabled:opacity-50 transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97]">
          {busy === "accept" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Принять {next}%
        </button>
        <button type="button" disabled={busy !== null} onClick={() => void decide("decline")} className="inline-flex h-10 items-center rounded-xl border border-white/10 px-4 text-[13px] text-white/80 hover:bg-white/[0.06] disabled:opacity-50">
          {busy === "decline" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Отказаться
        </button>
      </div>
    </section>
  );
}

/** The label's expenses on the artist: he confirms each (then it is taken back from his payouts) or declines it. */
function ExpensesCard({ expenses }: { expenses: LabelExpensesView }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [declining, setDeclining] = React.useState<string | null>(null);
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState("");
  const pending = expenses.items.filter((item) => item.status === "pending");

  async function decide(expenseId: string, decision: "confirm" | "decline") {
    setBusy(expenseId);
    setError("");
    const response = await fetch("/api/label/expenses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expenseId, decision, reason }) }).catch(() => null);
    const payload = ((await response?.json().catch(() => null)) ?? {}) as { error?: string };
    setBusy(null);
    if (!response?.ok) return setError(payload.error ?? "Не получилось. Попробуйте ещё раз.");
    setDeclining(null);
    setReason("");
    router.refresh();
  }

  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[18px] font-semibold text-white">Расходы лейбла на вас</h2>
        {pending.length ? <span className="rounded-full bg-[color-mix(in_srgb,var(--ux-accent)_20%,transparent)] px-2.5 py-0.5 text-[12px] text-white/85">ждут вашего ответа: {pending.length}</span> : null}
      </div>
      <p className="mt-1 text-[13px] text-white/50">
        Лейбл удерживает расход из ваших начислений, только если вы его подтвердили. Проверьте сумму и чек. Не согласны — отклоните и напишите почему, тогда ничего не удержат.
      </p>
      <ul className="mt-4 grid gap-2">
        {expenses.items.map((item) => (
          <li key={item.id} className="rounded-2xl border border-white/[0.06] bg-black/15 p-3 text-[13.5px]">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 sm:flex sm:flex-wrap sm:items-center">
              <span className="min-w-0 sm:flex-1">
                <span className="block break-words font-semibold text-white">{item.title}</span>
                <span className="block text-[12px] text-white/45">
                  {formatDate(item.createdAt)} ·{" "}
                  {item.receiptUrl ? (
                    <a href={item.receiptUrl} target="_blank" rel="noreferrer" className="text-white/70 underline underline-offset-4 hover:text-white">открыть чек</a>
                  ) : (
                    <span className="text-white/85/80">чек не приложен</span>
                  )}
                </span>
              </span>
              <span className="text-right font-semibold text-white tabular-nums">{rub(item.amount)}</span>
              {item.status === "pending" ? (
                <span className="col-span-2 flex gap-2">
                  <button type="button" disabled={busy !== null} onClick={() => void decide(item.id, "confirm")} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--ux-accent)] px-3 text-[12.5px] font-semibold text-white disabled:opacity-50 transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97]">
                    {busy === item.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Подтвердить
                  </button>
                  <button type="button" disabled={busy !== null} onClick={() => setDeclining(declining === item.id ? null : item.id)} className="inline-flex h-9 items-center rounded-xl border border-white/10 px-3 text-[12.5px] text-white/80 hover:bg-white/[0.06]">
                    Не согласен
                  </button>
                </span>
              ) : (
                <span className={`col-span-2 justify-self-start rounded-full px-2.5 py-0.5 text-[12px] ${item.status === "confirmed" ? "bg-emerald-400/15 text-emerald-200" : "bg-rose-400/15 text-rose-200"}`}>
                  {item.status === "confirmed" ? "подтверждён" : "отклонён"}
                </span>
              )}
            </div>
            {item.status === "declined" && item.declineReason ? <p className="mt-1.5 text-[12.5px] text-white/50">Вы написали: «{item.declineReason}»</p> : null}
            {declining === item.id ? (
              <div className="mt-2 flex flex-wrap gap-2">
                <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Почему не согласны — лейбл это увидит" className="h-10 min-w-[220px] flex-1 rounded-xl border border-white/10 bg-black/30 px-3 text-[13px] text-white placeholder:text-white/35" />
                <button type="button" disabled={busy !== null || reason.trim().length < 3} onClick={() => void decide(item.id, "decline")} className="inline-flex h-10 items-center rounded-xl border border-rose-300/30 px-3 text-[12.5px] text-rose-100 hover:bg-rose-400/10 disabled:opacity-40">
                  Отклонить расход
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {expenses.balance && expenses.balance.total > 0 ? (
        <p className="mt-3 text-[12.5px] text-white/50">
          Подтверждено {rub(expenses.balance.total)} · вернулось из начислений {rub(expenses.balance.recouped)}
          {expenses.balance.left > 0 ? ` · осталось ${rub(expenses.balance.left)}, это удержат из следующих отчётов.` : " · всё покрыто."}
        </p>
      ) : null}
      {error ? <p className="mt-2 text-[12.5px] text-rose-300">{error}</p> : null}
    </section>
  );
}

/** The artist switches on notifications from his label's own Telegram bot. */
function LabelBotCard({ brandName, bot }: { brandName: string; bot: { username: string; linked: boolean } }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  async function act(action: "link" | "unlink") {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/label/telegram", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const data = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
    setBusy(false);
    if (!response.ok) return setError(data.error ?? "Не получилось, попробуйте ещё раз.");
    if (action === "link" && data.url) window.open(data.url, "_blank", "noopener");
    router.refresh();
  }
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-[22px] border border-white/[0.07] bg-white/[0.03] p-4 sm:p-5">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#229ED9]/20 text-[#5cc2ff]">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden><path d="M21.5 4.3 2.9 11.5c-1.3.5-1.3 1.2-.2 1.5l4.8 1.5 1.8 5.6c.2.6.1.9.8.9.5 0 .7-.2 1-.5l2.3-2.2 4.8 3.5c.9.5 1.5.2 1.7-.8l3.1-14.7c.3-1.3-.5-1.9-1.5-1.5ZM9 14.2l9.1-5.8c.4-.3.8-.1.5.2l-7.6 6.9-.3 3.2L9 14.2Z" /></svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-white">{bot.linked ? "Уведомления в Telegram включены" : "Уведомления в Telegram"}</span>
        <span className="block text-[12.5px] text-white/50">{bot.linked ? `Приходят от @${bot.username}: релизы, выплаты, сообщения лейбла.` : `Релизы, выплаты и сообщения ${brandName} — сразу в Telegram, от @${bot.username}.`}</span>
        {error ? <span className="mt-1 block text-[12.5px] text-rose-300">{error}</span> : null}
      </span>
      {bot.linked ? (
        <button type="button" disabled={busy} onClick={() => void act("unlink")} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/10 px-3.5 text-[13px] text-white/75 hover:bg-white/[0.06]">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Отключить
        </button>
      ) : (
        <button type="button" disabled={busy} onClick={() => void act("link")} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--ux-accent)] px-4 text-[13px] font-semibold text-white transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97]">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Подключить Telegram
        </button>
      )}
    </section>
  );
}

"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Clock3, Infinity as InfinityIcon, Loader2, Send } from "lucide-react";

// Types only: the tariffs come as props from the page, which only partners can open.
import {
  PARTNER_API_ARTIST_BANDS,
  PARTNER_API_CATALOG_BANDS,
  PARTNER_API_INCOME_BANDS,
  type PartnerApiAccessState,
  type PartnerApiPlan,
  type PartnerApiPlanId
} from "@/lib/partner-api-plans";

export interface PartnerApiAccessProps {
  state: PartnerApiAccessState;
  priceFrom: string;
  plans: PartnerApiPlan[];
  /** The plan picked in the application. */
  chosenPlanId: PartnerApiPlanId | null;
  appliedAt: string | null;
  rejectReason: string | null;
  planTitle: string | null;
  paidUntil: string | null;
  graceEndsAt: string | null;
  lifetime: boolean;
  paymentReturn: "paid" | "waiting" | null;
  /** The free week can still be taken. */
  trialAvailable: boolean;
  trialUntil: string | null;
}

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow" });
const fmt = (iso: string | null) => (iso ? dateFormat.format(new Date(iso)) : "—");

const boxClass = "rounded-2xl border border-white/[0.06] bg-black/20 p-4 sm:p-5";
const inputClass =
  "w-full rounded-xl border border-white/10 bg-black/30 px-3.5 py-2.5 text-[14px] text-white placeholder:text-white/35 focus:border-[var(--ux-accent)] focus:outline-none";

function Banner({ tone, icon: Icon, title, text }: { tone: "ok" | "warn" | "bad" | "info"; icon: typeof Clock3; title: string; text?: string }) {
  const tones = {
    ok: "border-emerald-300/25 bg-emerald-400/10 text-emerald-100",
    warn: "border-amber-300/25 bg-amber-400/10 text-amber-100",
    bad: "border-red-300/25 bg-red-400/10 text-red-100",
    info: "border-white/10 bg-white/[0.04] text-white"
  } as const;
  return (
    <div role={tone === "bad" || tone === "warn" ? "alert" : undefined} className={`flex gap-3 rounded-2xl border p-4 ${tones[tone]}`}>
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p className="text-[14.5px] font-semibold">{title}</p>
        {text ? <p className="mt-1 text-[13.5px] leading-relaxed opacity-80">{text}</p> : null}
      </div>
    </div>
  );
}

function BandPicker({ title, options, value, onChange }: { title: string; options: ReadonlyArray<{ id: string; label: string }>; value: string | null; onChange: (next: string) => void }) {
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 text-[13px] font-semibold text-white/80">{title}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            aria-pressed={value === option.id}
            className={`rounded-full border px-3.5 py-1.5 text-[13px] transition-colors ${value === option.id ? "border-[var(--ux-accent)] bg-[color-mix(in_srgb,var(--ux-accent)_16%,transparent)] text-white" : "border-white/10 text-white/70 hover:border-white/25"}`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function TrialButton() {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  async function start() {
    setBusy(true);
    setError("");
    const response = await fetch("/api/partner/api-access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "trial" }) }).catch(() => null);
    const payload = (await response?.json().catch(() => null)) as { error?: string } | null;
    if (!response?.ok) {
      setError(payload?.error ?? "Не удалось включить пробную неделю.");
      setBusy(false);
      return;
    }
    window.location.href = "/dashboard/partner/platform";
  }
  return (
    <div className="grid gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
      <div className="text-[15px] font-semibold text-white">Сначала попробовать — 7 дней бесплатно</div>
      <p className="text-[13px] leading-relaxed text-white/60">
        Откроется ваша платформа целиком: договор, касса, оформление, домен, приглашение артистов, проверка релизов, API с тестовыми ключами.
        Выпуск релизов на площадки — после оплаты: всё, что артисты пришлют за неделю, дождётся вас.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={start} disabled={busy} className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-4 py-2 text-[14px] font-semibold text-white hover:bg-white/[0.06] disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Включить пробную неделю
        </button>
        {error ? <span role="alert" className="text-[13px] text-red-300">{error}</span> : null}
      </div>
    </div>
  );
}

function ApplicationForm({ again, plans, initialPlanId }: { again: boolean; plans: PartnerApiPlan[]; initialPlanId: PartnerApiPlanId | null }) {
  const [planId, setPlanId] = React.useState<PartnerApiPlanId | null>(initialPlanId);
  const [project, setProject] = React.useState("");
  const [site, setSite] = React.useState("");
  const [contact, setContact] = React.useState("");
  const [catalogSize, setCatalogSize] = React.useState<string | null>(null);
  const [artistsCount, setArtistsCount] = React.useState<string | null>(null);
  const [monthlyIncome, setMonthlyIncome] = React.useState<string | null>(null);
  const [distributor, setDistributor] = React.useState("");
  const [imprint, setImprint] = React.useState("");
  const [imprintRights, setImprintRights] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!planId) {
      setError("Выберите тариф.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/partner/api-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project, planId, site, contact, catalogSize, artistsCount, monthlyIncome, distributor, imprint, imprintRights })
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось отправить заявку.");
      window.location.reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось отправить заявку.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-[13px] font-semibold text-white/80">Тариф</legend>
        <div className="grid gap-2 md:grid-cols-3">
          {plans.map((plan) => {
            const selected = plan.id === planId;
            return (
              <label
                key={plan.id}
                className={`flex cursor-pointer flex-col rounded-2xl border p-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--ux-accent)] ${
                  selected ? "border-[var(--ux-accent)] bg-[color-mix(in_srgb,var(--ux-accent)_12%,transparent)]" : "border-white/[0.08] bg-black/20 hover:border-white/20"
                }`}
              >
                <input type="radio" name="api-plan" value={plan.id} checked={selected} onChange={() => setPlanId(plan.id)} className="sr-only" />
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[14px] font-semibold text-white">
                    {plan.id === "lifetime" ? <InfinityIcon className="h-4 w-4 text-[var(--ux-accent)]" aria-hidden /> : null}
                    {plan.title}
                  </span>
                  <span aria-hidden className={`grid h-4 w-4 place-items-center rounded-full border ${selected ? "border-[var(--ux-accent)]" : "border-white/30"}`}>
                    {selected ? <span className="h-2 w-2 rounded-full bg-[var(--ux-accent)]" /> : null}
                  </span>
                </span>
                <span className="mt-1.5 text-[19px] font-semibold tracking-tight text-white">{plan.priceLabel}</span>
                <span className="mt-0.5 text-[13px] font-semibold text-emerald-200">{plan.royaltyPercent}% дохода вам</span>
                <span className="mt-0.5 text-[12.5px] text-white/50">{plan.note}</span>
              </label>
            );
          })}
        </div>
        <span className="text-[12.5px] text-white/45">Оплата — после одобрения заявки. Тариф можно будет поменять перед оплатой.</span>
      </fieldset>
      <div className="grid gap-1.5">
        <label className="grid gap-1.5">
          <span className="text-[13px] font-semibold text-white/80">Импринт — название лейбла на площадках</span>
          <input value={imprint} onChange={(event) => setImprint(event.target.value)} maxLength={80} required placeholder="Например: Northline Records" className={inputClass} />
        </label>
        <span className="text-[12.5px] text-white/45">Одобрим вместе с заявкой — и все релизы ваших артистов выйдут под ним (℗ на площадках).</span>
        <label className="flex items-start gap-2 text-[12.5px] text-white/65">
          <input type="checkbox" checked={imprintRights} onChange={(event) => { setImprintRights(event.target.checked); setError(""); }} className="mt-0.5" />
          <span>Название принадлежит нам, мы вправе выпускать под ним музыку.</span>
        </label>
      </div>
      <BandPicker title="Сколько у вас релизов" options={PARTNER_API_CATALOG_BANDS} value={catalogSize} onChange={setCatalogSize} />
      <BandPicker title="Сколько артистов" options={PARTNER_API_ARTIST_BANDS} value={artistsCount} onChange={setArtistsCount} />
      <BandPicker title="Доход каталога с площадок" options={PARTNER_API_INCOME_BANDS} value={monthlyIncome} onChange={setMonthlyIncome} />
      <label className="grid gap-1.5">
        <span className="text-[13px] font-semibold text-white/80">Где выпускаетесь сейчас</span>
        <input value={distributor} onChange={(event) => setDistributor(event.target.value)} maxLength={200} placeholder="Например: сами через …, другой дистрибьютор, ещё нигде" className={inputClass} />
      </label>
      <label className="grid gap-1.5">
        <span className="text-[13px] font-semibold text-white/80">Расскажите о проекте</span>
        <textarea
          value={project}
          onChange={(event) => setProject(event.target.value)}
          rows={4}
          maxLength={2000}
          required
          placeholder="Кто вы, сколько у вас артистов, как хотите использовать платформу: свой сайт, бот, своя дистрибуция…"
          className={`${inputClass} resize-y`}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-[13px] font-semibold text-white/80">Сайт или соцсети</span>
          <input value={site} onChange={(event) => setSite(event.target.value)} maxLength={300} placeholder="https://…" className={inputClass} />
        </label>
        <label className="grid gap-1.5">
          <span className="text-[13px] font-semibold text-white/80">Как с вами связаться</span>
          <input value={contact} onChange={(event) => setContact(event.target.value)} maxLength={200} placeholder="@telegram или телефон" className={inputClass} />
        </label>
      </div>
      {error ? <p role="alert" className="text-[13.5px] text-red-300">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--ux-accent)] px-5 py-2.5 text-[14px] font-semibold text-white transition-transform active:scale-[0.97] disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
          {again ? "Подать заявку ещё раз" : "Подать заявку"}
        </button>
        <span className="text-[12.5px] text-white/45">Ответим в кабинете, в Telegram и на почту.</span>
      </div>
    </form>
  );
}

function PlanCards({ plans, lifetime, actionLabel, chosenPlanId = null }: { plans: PartnerApiPlan[]; lifetime: boolean; actionLabel: string; chosenPlanId?: PartnerApiPlanId | null }) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");

  async function pay(planId: string) {
    setBusy(planId);
    setError("");
    try {
      const response = await fetch("/api/partner/api-access/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId })
      });
      const payload = (await response.json().catch(() => null)) as { confirmationUrl?: string; error?: string } | null;
      if (!response.ok || !payload?.confirmationUrl) throw new Error(payload?.error ?? "Не удалось открыть оплату.");
      window.location.href = payload.confirmationUrl;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось открыть оплату.");
      setBusy(null);
    }
  }

  if (lifetime) return null;
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 md:grid-cols-3">
        {plans.map((plan) => (
          <div key={plan.id} className={`flex flex-col rounded-2xl border p-5 ${plan.id === chosenPlanId ? "border-[var(--ux-accent)] bg-[color-mix(in_srgb,var(--ux-accent)_12%,transparent)]" : "border-white/[0.08] bg-black/20"}`}>
            <p className="flex items-center justify-between gap-2 text-[15px] font-semibold text-white">
              <span className="flex items-center gap-2">
                {plan.id === "lifetime" ? <InfinityIcon className="h-4 w-4 text-[var(--ux-accent)]" aria-hidden /> : null}
                {plan.title}
              </span>
              {plan.id === chosenPlanId ? <span className="rounded-full bg-[var(--ux-accent)] px-2 py-0.5 text-[11.5px] font-semibold text-white">Вы выбрали</span> : null}
            </p>
            <p className="mt-2 text-[24px] font-semibold tracking-tight text-white">{plan.priceLabel}</p>
            <p className="mt-1 text-[13.5px] font-semibold text-emerald-200">{plan.royaltyPercent}% дохода вам</p>
            <p className="mb-4 mt-1 text-[13px] text-white/50">{plan.note}</p>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void pay(plan.id)}
              className="mt-auto inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-[14px] font-semibold text-black transition-transform active:scale-[0.97] disabled:opacity-60"
            >
              {busy === plan.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {plan.id === "lifetime" && actionLabel === "Продлить" ? "Перейти на «Навсегда»" : actionLabel}
            </button>
          </div>
        ))}
      </div>
      {error ? <p role="alert" className="text-[13.5px] text-red-300">{error}</p> : null}
      <p className="text-[12.5px] leading-relaxed text-white/45">
        Если продление не оплачено, 3 дня всё работает как обычно, потом приём новых релизов останавливается. Каталог, отчёты и статистика остаются у вас.
      </p>
    </div>
  );
}

/** The access block at the bottom of «API и White Label»: application → decision → tariffs → subscription. */
export function PartnerApiAccess(props: PartnerApiAccessProps) {
  const { state } = props;
  return (
    <div className={`${boxClass} grid gap-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[17px] font-semibold text-white">Подключение</h3>
        {state === "none" || state === "applied" || state === "rejected" ? (
          <span className="rounded-full border border-white/10 px-3 py-1 text-[13px] font-semibold text-white/80">{props.priceFrom}</span>
        ) : null}
      </div>

      {props.paymentReturn === "paid" ? <Banner tone="ok" icon={CheckCircle2} title="Оплата прошла" text="Спасибо! Подписка активна." /> : null}
      {props.paymentReturn === "waiting" ? (
        <Banner tone="info" icon={Clock3} title="Ждём подтверждение оплаты" text="Обычно это минута. Обновите страницу чуть позже — подписка включится сама." />
      ) : null}

      {state === "none" ? (
        <>
          <p className="max-w-[720px] text-[13.5px] leading-relaxed text-white/60">
            Подключаем по заявке. Выберите тариф и расскажите о себе — мы посмотрим проект и после одобрения откроем оплату.
          </p>
          <ApplicationForm again={false} plans={props.plans} initialPlanId={null} />
        </>
      ) : null}

      {state === "rejected" ? (
        <>
          <Banner tone="bad" icon={AlertTriangle} title="Пока не можем подключить" text={props.rejectReason ? `Причина: ${props.rejectReason}` : undefined} />
          <ApplicationForm again plans={props.plans} initialPlanId={props.chosenPlanId} />
        </>
      ) : null}

      {state === "applied" ? (
        <Banner
          tone="info"
          icon={Clock3}
          title="Заявка на рассмотрении"
          text={`Отправлена ${fmt(props.appliedAt)}${props.plans.find((plan) => plan.id === props.chosenPlanId) ? `, тариф «${props.plans.find((plan) => plan.id === props.chosenPlanId)!.title}»` : ""} — как только решим, напишем в кабинет, в Telegram и на почту.`}
        />
      ) : null}

      {state === "approved" ? (
        <>
          <Banner tone="ok" icon={CheckCircle2} title="Заявка одобрена" text="Оплатите выбранный тариф или возьмите другой — или сначала попробуйте неделю бесплатно." />
          {props.trialAvailable ? <TrialButton /> : null}
          <PlanCards plans={props.plans} lifetime={false} actionLabel="Оплатить" chosenPlanId={props.chosenPlanId} />
        </>
      ) : null}

      {state === "trial" ? (
        <>
          <Banner
            tone="info"
            icon={Clock3}
            title={`Пробная неделя — до ${fmt(props.trialUntil)}`}
            text="Платформа работает: настраивайте, приглашайте артистов, проверяйте релизы. Выпуск на площадки включится после оплаты."
          />
          <a href="/dashboard/partner/platform" className="w-fit text-[14px] font-semibold text-[var(--ux-accent)] hover:underline">Открыть мою платформу →</a>
          <PlanCards plans={props.plans} lifetime={false} actionLabel="Оплатить" chosenPlanId={props.chosenPlanId} />
        </>
      ) : null}

      {state === "active" ? (
        <>
          <Banner
            tone="ok"
            icon={CheckCircle2}
            title={`Подписка активна: ${props.planTitle ?? "—"}`}
            text={props.lifetime ? "Без срока — платить больше не нужно." : `Оплачено до ${fmt(props.paidUntil)}`}
          />
          <a href="/dashboard/partner/platform" className="w-fit text-[14px] font-semibold text-[var(--ux-accent)] hover:underline">Открыть мою платформу →</a>
          {!props.lifetime ? <PlanCards plans={props.plans} lifetime={props.lifetime} actionLabel="Продлить" /> : null}
        </>
      ) : null}

      {state === "grace" ? (
        <>
          <Banner
            tone="warn"
            icon={AlertTriangle}
            title="Подписка закончилась — оплатите продление"
            text={`Оплачено было до ${fmt(props.paidUntil)}, до ${fmt(props.graceEndsAt)} всё ещё работает — потом приём новых релизов остановится.`}
          />
          <PlanCards plans={props.plans} lifetime={false} actionLabel="Оплатить" />
        </>
      ) : null}

      {state === "frozen" ? (
        <>
          <Banner
            tone="bad"
            icon={AlertTriangle}
            title="Приём новых релизов остановлен"
            text="Подписка не оплачена. Каталог, статусы, отчёты и статистика остаются доступны. Оплатите — и всё сразу включится."
          />
          <PlanCards plans={props.plans} lifetime={false} actionLabel="Оплатить" />
        </>
      ) : null}
    </div>
  );
}

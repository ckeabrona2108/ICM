"use client";

import * as React from "react";
import { ArrowUpRight } from "lucide-react";

import {
  PARTNER_API_STATE_LABEL,
  partnerApiAccessState,
  partnerApiGraceEndsAt,
  partnerApiPlan,
  type PartnerApiAccessState,
  type PartnerApiSubscription,
  bandLabel,
  PARTNER_API_ARTIST_BANDS,
  PARTNER_API_CATALOG_BANDS,
  PARTNER_API_INCOME_BANDS
} from "@/lib/partner-api-plans";
import type { AdminPartnerApiItem } from "@/lib/partner-api-subscription";

const dateTime = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Moscow" });
const dateOnly = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeZone: "Europe/Moscow" });
const STATE_TONE: Record<PartnerApiAccessState, string> = {
  none: "bg-white/10 text-white/60",
  applied: "bg-[#7b61ff]/25 text-[#d3c9ff]",
  rejected: "bg-white/10 text-white/60",
  approved: "bg-sky-400/15 text-sky-200",
  trial: "bg-sky-400/15 text-sky-200",
  active: "bg-emerald-400/15 text-emerald-200",
  grace: "bg-amber-400/15 text-amber-200",
  frozen: "bg-red-400/15 text-red-200"
};

type Filter = "applied" | "approved" | "paying" | "problems" | "rejected" | "all";
const FILTERS: Array<[Filter, string, (state: PartnerApiAccessState) => boolean]> = [
  ["applied", "Новые", (state) => state === "applied"],
  ["approved", "Ждут оплату", (state) => state === "approved"],
  ["paying", "Платят", (state) => state === "active"],
  ["problems", "Не продлили", (state) => state === "grace" || state === "frozen"],
  ["rejected", "Отказали", (state) => state === "rejected"],
  ["all", "Все", () => true]
];

function subscriptionLine(subscription: PartnerApiSubscription): string {
  const plan = subscription.planId ? partnerApiPlan(subscription.planId) : null;
  if (subscription.lifetime) return "Навсегда";
  if (!subscription.paidUntil) return "Не оплачено";
  const grace = partnerApiGraceEndsAt(subscription);
  return `${plan?.title ?? "—"}, до ${dateOnly.format(new Date(subscription.paidUntil))}${grace ? ` (льготные до ${dateOnly.format(grace)})` : ""}`;
}

export function AdminPartnerApi({ initial }: { initial: AdminPartnerApiItem[] }) {
  const [items, setItems] = React.useState(initial);
  const [filter, setFilter] = React.useState<Filter>(() => (initial.some((item) => partnerApiAccessState(item.subscription) === "applied") ? "applied" : "all"));
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const [reasons, setReasons] = React.useState<Record<string, string>>({});
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const [imprints, setImprints] = React.useState<Record<string, string>>({});

  const withState = items.map((item) => ({ item, state: partnerApiAccessState(item.subscription) }));
  const visible = withState.filter(({ state }) => FILTERS.find(([key]) => key === filter)![2](state));

  async function save(partnerId: string, change: { decision?: "approve" | "reject"; rejectReason?: string; adminNote?: string | null; imprint?: string }) {
    if (change.decision === "approve" && !window.confirm(`Одобрить заявку и импринт «${change.imprint ?? ""}»? Партнёр сразу получит письмо с тарифами, а релизы его артистов пойдут под этим импринтом.`)) return;
    setBusy(partnerId);
    setError("");
    try {
      const response = await fetch("/api/admin/partner-api", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partnerId, ...change })
      });
      const payload = (await response.json().catch(() => null)) as { subscription?: PartnerApiSubscription; error?: string } | null;
      if (!response.ok || !payload?.subscription) throw new Error(payload?.error ?? "Не удалось сохранить.");
      setItems((current) => current.map((item) => (item.partnerId === partnerId ? { ...item, subscription: payload.subscription! } : item)));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось сохранить.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([key, label, match]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${filter === key ? "border-white bg-white text-black" : "border-white/15 text-white/70 hover:text-white"}`}
          >
            {label} <span className="ml-1 opacity-60">{withState.filter(({ state }) => match(state)).length}</span>
          </button>
        ))}
      </div>
      {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
      {visible.length === 0 ? (
        <p className="rounded-2xl border border-white/10 p-5 text-sm text-white/70">Здесь пока пусто.</p>
      ) : (
        <ul className="space-y-4">
          {visible.map(({ item, state }) => {
            const application = item.subscription.application!;
            const paid = item.subscription.payments.reduce((sum, payment) => sum + payment.amountRub, 0);
            return (
              <li key={item.partnerId} className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-white [overflow-wrap:anywhere]">{item.brandName}</h2>
                    <p className="mt-1 text-sm text-white/60 [overflow-wrap:anywhere]">
                      {item.userName ? `${item.userName} · ` : ""}{item.userEmail} · {item.slug}.icecreammusic.net
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-sm text-white/60">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATE_TONE[state]}`}>{PARTNER_API_STATE_LABEL[state]}</span>
                    <time dateTime={application.appliedAt}>{dateTime.format(new Date(application.appliedAt))} МСК</time>
                  </div>
                </div>

                <p className="whitespace-pre-wrap text-sm leading-relaxed text-white/90 [overflow-wrap:anywhere]">{application.project}</p>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/65">
                  {application.site ? (
                    <a href={/^https?:\/\//u.test(application.site) ? application.site : `https://${application.site}`} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-[#d3c9ff] hover:underline [overflow-wrap:anywhere]">
                      {application.site} <ArrowUpRight className="size-3.5" aria-hidden />
                    </a>
                  ) : null}
                  {application.planId ? <span>Выбрал: {partnerApiPlan(application.planId)?.title} — {partnerApiPlan(application.planId)?.priceLabel}</span> : null}
                  {application.contact ? <span className="[overflow-wrap:anywhere]">Связь: {application.contact}</span> : null}
                  {application.catalogSize ? <span>Релизов: {bandLabel(PARTNER_API_CATALOG_BANDS, application.catalogSize)}</span> : null}
                  {application.artistsCount ? <span>Артистов: {bandLabel(PARTNER_API_ARTIST_BANDS, application.artistsCount)}</span> : null}
                  {application.monthlyIncome ? <span>Доход: {bandLabel(PARTNER_API_INCOME_BANDS, application.monthlyIncome)}</span> : null}
                  {application.distributor ? <span className="[overflow-wrap:anywhere]">Сейчас: {application.distributor}</span> : null}
                  {application.imprint ? <span className="font-semibold text-white/85 [overflow-wrap:anywhere]">Импринт: {application.imprint}{state !== "applied" && state !== "rejected" ? " ✓" : ""}</span> : null}
                  {item.subscription.trialUntil && !item.subscription.payments.length ? <span>Пробная неделя до {dateTime.format(new Date(item.subscription.trialUntil))}</span> : null}
                  {state !== "applied" && state !== "rejected" ? <span>Подписка: {subscriptionLine(item.subscription)}</span> : null}
                  {paid > 0 ? <span>Оплачено всего: {paid.toLocaleString("ru-RU")} ₽ ({item.subscription.payments.length})</span> : null}
                  {state === "rejected" && application.rejectReason ? <span>Причина отказа: {application.rejectReason}</span> : null}
                </div>

                <textarea
                  value={notes[item.partnerId] ?? item.subscription.adminNote ?? ""}
                  onChange={(event) => setNotes((current) => ({ ...current, [item.partnerId]: event.target.value }))}
                  onBlur={() => {
                    const value = notes[item.partnerId];
                    if (value !== undefined && value !== (item.subscription.adminNote ?? "")) void save(item.partnerId, { adminNote: value });
                  }}
                  maxLength={1000}
                  rows={2}
                  placeholder="Заметка для команды — партнёр её не видит"
                  className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-sm text-white placeholder:text-white/35"
                />

                {state === "applied" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex w-full flex-wrap items-center gap-2 text-sm text-white/60">
                      Импринт для площадок
                      <input
                        value={imprints[item.partnerId] ?? application.imprint ?? ""}
                        onChange={(event) => setImprints((current) => ({ ...current, [item.partnerId]: event.target.value }))}
                        maxLength={80}
                        placeholder="Название лейбла"
                        className="min-w-[220px] flex-1 rounded-full border border-white/10 bg-black/30 px-4 py-1.5 text-sm text-white placeholder:text-white/35"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy === item.partnerId || !(imprints[item.partnerId] ?? application.imprint ?? "").trim()}
                      onClick={() => void save(item.partnerId, { decision: "approve", imprint: (imprints[item.partnerId] ?? application.imprint ?? "").trim() })}
                      className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-black disabled:opacity-50"
                    >
                      Одобрить
                    </button>
                    <input
                      value={reasons[item.partnerId] ?? ""}
                      onChange={(event) => setReasons((current) => ({ ...current, [item.partnerId]: event.target.value }))}
                      maxLength={500}
                      placeholder="Причина отказа — партнёр её увидит"
                      className="min-w-[220px] flex-1 rounded-full border border-white/10 bg-black/30 px-4 py-1.5 text-sm text-white placeholder:text-white/35"
                    />
                    <button
                      type="button"
                      disabled={busy === item.partnerId || !(reasons[item.partnerId] ?? "").trim()}
                      onClick={() => void save(item.partnerId, { decision: "reject", rejectReason: reasons[item.partnerId] })}
                      className="rounded-full border border-white/15 px-4 py-1.5 text-sm font-semibold text-white/80 hover:bg-white/[0.06] disabled:opacity-40"
                    >
                      Отклонить
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

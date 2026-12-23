/**
 * API access for partners (our platform under the partner's brand): a paid subscription that only an
 * approved partner can buy. Prices are not public on the site: only partners see them, in the
 * application form of their cabinet (they pick a plan when applying). Safe for client components.
 */

export type PartnerApiPlanId = "monthly" | "yearly" | "lifetime";

export interface PartnerApiPlan {
  id: PartnerApiPlanId;
  title: string;
  priceRub: number;
  /** Share of the royalties the partner keeps on this plan. */
  royaltyPercent: number;
  /** Days one payment adds; null for the one-off plan that never ends. */
  periodDays: number | null;
  priceLabel: string;
  note: string;
}

export const PARTNER_API_PLANS: readonly PartnerApiPlan[] = [
  { id: "monthly", title: "Ежемесячный", priceRub: 1499, royaltyPercent: 90, periodDays: 30, priceLabel: "1 499 ₽ в месяц", note: "Оплата каждый месяц" },
  { id: "yearly", title: "Годовой", priceRub: 5999, royaltyPercent: 90, periodDays: 365, priceLabel: "5 999 ₽ в год", note: "Выгоднее помесячной оплаты в 3 раза" },
  { id: "lifetime", title: "Навсегда", priceRub: 49999, royaltyPercent: 95, periodDays: null, priceLabel: "49 999 ₽ один раз", note: "Один платёж, доступ без срока" }
];

/** What the presentation may say before approval. */
export const PARTNER_API_PRICE_FROM = "от 1 499 ₽";

/** Free days to set up the platform once the application is approved: everything but delivery. */
export const PARTNER_API_TRIAL_DAYS = 7;

/** Answers in the application, so we see at once who came. */
export const PARTNER_API_CATALOG_BANDS = [
  { id: "0-50", label: "до 50 релизов" },
  { id: "50-500", label: "50–500" },
  { id: "500-5000", label: "500–5 000" },
  { id: "5000+", label: "больше 5 000" }
] as const;
export const PARTNER_API_ARTIST_BANDS = [
  { id: "1-5", label: "1–5 артистов" },
  { id: "5-20", label: "5–20" },
  { id: "20-100", label: "20–100" },
  { id: "100+", label: "больше 100" }
] as const;
export const PARTNER_API_INCOME_BANDS = [
  { id: "0-10k", label: "до 10 000 ₽ в месяц" },
  { id: "10k-100k", label: "10–100 тыс. ₽" },
  { id: "100k-1m", label: "100 тыс. – 1 млн ₽" },
  { id: "1m+", label: "больше 1 млн ₽" },
  { id: "new", label: "только начинаем" }
] as const;

export function bandLabel(list: ReadonlyArray<{ id: string; label: string }>, id: string | null): string | null {
  return list.find((item) => item.id === id)?.label ?? null;
}

/** Days after the paid period ends while everything still works. */
export const PARTNER_API_GRACE_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

export function partnerApiPlan(id: unknown): PartnerApiPlan | null {
  return PARTNER_API_PLANS.find((plan) => plan.id === id) ?? null;
}

export type PartnerApiApplicationStatus = "pending" | "approved" | "rejected";

export interface PartnerApiPayment {
  providerPaymentId: string;
  planId: PartnerApiPlanId;
  amountRub: number;
  paidAt: string;
}

export interface PartnerApiPendingPayment {
  ref: string;
  providerPaymentId: string;
  planId: PartnerApiPlanId;
  amountRub: number;
  createdAt: string;
}

/** One row per partner, kept in platform_settings (no table of its own). */
export interface PartnerApiSubscription {
  application: {
    status: PartnerApiApplicationStatus;
    project: string;
    /** The plan the partner picked when applying; he may still pay for another one. */
    planId: PartnerApiPlanId | null;
    site: string | null;
    contact: string | null;
    catalogSize: string | null;
    artistsCount: string | null;
    monthlyIncome: string | null;
    /** Where the label releases now. */
    distributor: string | null;
    /** The label's imprint (℗ on the stores): approved together with the application. */
    imprint: string | null;
    appliedAt: string;
    reviewedAt: string | null;
    rejectReason: string | null;
  } | null;
  planId: PartnerApiPlanId | null;
  /** End of the paid period; null before the first payment and on the lifetime plan. */
  paidUntil: string | null;
  lifetime: boolean;
  /** End of the free week, once taken; null when never taken. */
  trialUntil: string | null;
  payments: PartnerApiPayment[];
  pendingPayment: PartnerApiPendingPayment | null;
  /** Admin note, never shown to the partner. */
  adminNote: string | null;
}

export const EMPTY_PARTNER_API_SUBSCRIPTION: PartnerApiSubscription = {
  application: null,
  planId: null,
  paidUntil: null,
  lifetime: false,
  trialUntil: null,
  payments: [],
  pendingPayment: null,
  adminNote: null
};

/**
 * Where the partner stands:
 * - none: never applied; applied: waiting for us; rejected: we said no (may apply again);
 * - approved: approved, nothing paid yet (sees the tariffs, may take the free week);
 * - trial: the free week: the platform works, releases wait for payment to be sent to us;
 * - active: paid; grace: period ended less than 3 days ago, still works;
 * - frozen: unpaid after the grace days: no new releases, everything already there stays visible.
 */
export type PartnerApiAccessState = "none" | "applied" | "rejected" | "approved" | "trial" | "active" | "grace" | "frozen";

export function partnerApiAccessState(subscription: PartnerApiSubscription, now: Date = new Date()): PartnerApiAccessState {
  const application = subscription.application;
  if (!application) return "none";
  if (application.status === "pending") return "applied";
  if (application.status === "rejected") return "rejected";
  if (subscription.lifetime) return "active";
  if (!subscription.paidUntil) {
    if (!subscription.trialUntil) return "approved";
    return now.getTime() < new Date(subscription.trialUntil).getTime() ? "trial" : "frozen";
  }
  const end = new Date(subscription.paidUntil).getTime();
  if (now.getTime() < end) return "active";
  if (now.getTime() < end + PARTNER_API_GRACE_DAYS * DAY_MS) return "grace";
  return "frozen";
}

/** New releases go to us (delivery) only while the subscription is paid. */
export function partnerApiCanSendReleases(state: PartnerApiAccessState): boolean {
  return state === "active" || state === "grace";
}

/** Artists can sign up and send releases to the label: paid, or the free week. */
export function partnerApiPlatformOpen(state: PartnerApiAccessState): boolean {
  return state === "active" || state === "grace" || state === "trial";
}

/** The label has a platform at all (its admin, its catalogue), even when unpaid. */
export function partnerApiHasPlatform(state: PartnerApiAccessState): boolean {
  return state === "active" || state === "grace" || state === "trial" || state === "frozen";
}

/** The moment access stops working completely (end of the grace days); null on lifetime or unpaid. */
export function partnerApiGraceEndsAt(subscription: PartnerApiSubscription): Date | null {
  if (subscription.lifetime || !subscription.paidUntil) return null;
  return new Date(new Date(subscription.paidUntil).getTime() + PARTNER_API_GRACE_DAYS * DAY_MS);
}

/**
 * The new end of the paid period after a payment: counted from the current end while it is still
 * ahead, otherwise from now (days missed while frozen are not charged).
 */
export function extendPartnerApiPeriod(paidUntil: string | null, plan: PartnerApiPlan, now: Date = new Date()): string | null {
  if (plan.periodDays === null) return null;
  const current = paidUntil ? new Date(paidUntil).getTime() : 0;
  const start = Math.max(current, now.getTime());
  return new Date(start + plan.periodDays * DAY_MS).toISOString();
}

export const PARTNER_API_STATE_LABEL: Record<PartnerApiAccessState, string> = {
  none: "Не подавал заявку",
  applied: "Заявка на рассмотрении",
  rejected: "Отклонена",
  approved: "Одобрена, ждём оплату",
  trial: "Пробная неделя",
  active: "Подписка активна",
  grace: "Льготные дни",
  frozen: "Заморожен: не оплачен"
};

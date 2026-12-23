import { validImprintName } from "@/lib/imprint-policy";
import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  EMPTY_PARTNER_API_SUBSCRIPTION,
  extendPartnerApiPeriod,
  partnerApiAccessState,
  PARTNER_API_ARTIST_BANDS,
  PARTNER_API_CATALOG_BANDS,
  PARTNER_API_INCOME_BANDS,
  PARTNER_API_TRIAL_DAYS,
  partnerApiPlan,
  type PartnerApiApplicationStatus,
  type PartnerApiPayment,
  type PartnerApiPendingPayment,
  type PartnerApiPlanId,
  type PartnerApiSubscription
} from "@/lib/partner-api-plans";
import {
  createYooKassaPayment,
  getYooKassaPayment,
  isConfirmedYooKassaPayment,
  type YooKassaPaymentDetails
} from "@/lib/yookassa";

/**
 * The partner API subscription: application → our approval → payment through our YooKassa →
 * paid period. One platform_settings row per partner (`partner_api_subscription:<partnerId>`).
 */
type Db = PrismaClient | Prisma.TransactionClient;

export const PARTNER_API_PAYMENT_PURPOSE = "partner_api_subscription";
const KEY_PREFIX = "partner_api_subscription:";
const keyFor = (partnerId: string) => `${KEY_PREFIX}${partnerId}`;

export class PartnerApiError extends Error {}

const PLAN_IDS: readonly PartnerApiPlanId[] = ["monthly", "yearly", "lifetime"];
const STATUSES: readonly PartnerApiApplicationStatus[] = ["pending", "approved", "rejected"];

const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);
const planIdOf = (value: unknown): PartnerApiPlanId | null =>
  (PLAN_IDS as readonly unknown[]).includes(value) ? (value as PartnerApiPlanId) : null;

export function parsePartnerApiSubscription(value: unknown): PartnerApiSubscription {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...EMPTY_PARTNER_API_SUBSCRIPTION, payments: [] };
  const row = value as Record<string, unknown>;
  const app = row.application && typeof row.application === "object" ? (row.application as Record<string, unknown>) : null;
  const status = app && (STATUSES as readonly unknown[]).includes(app.status) ? (app.status as PartnerApiApplicationStatus) : null;
  const payments: PartnerApiPayment[] = Array.isArray(row.payments)
    ? row.payments.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const p = item as Record<string, unknown>;
        const planId = planIdOf(p.planId);
        const providerPaymentId = str(p.providerPaymentId);
        const paidAt = str(p.paidAt);
        if (!planId || !providerPaymentId || !paidAt || typeof p.amountRub !== "number") return [];
        return [{ providerPaymentId, planId, amountRub: p.amountRub, paidAt }];
      })
    : [];
  const pending = row.pendingPayment && typeof row.pendingPayment === "object" ? (row.pendingPayment as Record<string, unknown>) : null;
  const pendingPlan = pending ? planIdOf(pending.planId) : null;
  const pendingPayment: PartnerApiPendingPayment | null =
    pending && pendingPlan && str(pending.ref) && str(pending.providerPaymentId) && typeof pending.amountRub === "number"
      ? {
          ref: pending.ref as string,
          providerPaymentId: pending.providerPaymentId as string,
          planId: pendingPlan,
          amountRub: pending.amountRub,
          createdAt: str(pending.createdAt) ?? new Date(0).toISOString()
        }
      : null;
  return {
    application:
      app && status && str(app.appliedAt)
        ? {
            status,
            project: str(app.project) ?? "",
            planId: planIdOf(app.planId),
            site: str(app.site),
            contact: str(app.contact),
            catalogSize: str(app.catalogSize),
            artistsCount: str(app.artistsCount),
            monthlyIncome: str(app.monthlyIncome),
            distributor: str(app.distributor),
            imprint: str(app.imprint),
            appliedAt: app.appliedAt as string,
            reviewedAt: str(app.reviewedAt),
            rejectReason: str(app.rejectReason)
          }
        : null,
    planId: planIdOf(row.planId),
    paidUntil: str(row.paidUntil),
    lifetime: row.lifetime === true,
    trialUntil: str(row.trialUntil),
    payments,
    pendingPayment,
    adminNote: str(row.adminNote)
  };
}

export async function readPartnerApiSubscription(db: Db, partnerId: string): Promise<PartnerApiSubscription> {
  const row = await db.platform_settings.findUnique({ where: { key: keyFor(partnerId) }, select: { value_json: true } });
  return parsePartnerApiSubscription(row?.value_json);
}

async function writeSubscription(db: Db, partnerId: string, userId: string | null, next: PartnerApiSubscription): Promise<void> {
  const json = next as unknown as Prisma.InputJsonValue;
  await db.platform_settings.upsert({
    where: { key: keyFor(partnerId) },
    create: { id: randomUUID(), key: keyFor(partnerId), value_json: json, updated_by_id: userId },
    update: { value_json: json, updated_by_id: userId }
  });
}

/** Reads the row under a lock, so two payments or two reviews never overwrite each other. */
async function updateLocked(
  prisma: PrismaClient,
  partnerId: string,
  userId: string | null,
  change: (current: PartnerApiSubscription) => PartnerApiSubscription | null
): Promise<PartnerApiSubscription> {
  return prisma.$transaction(async (tx) => {
    await tx.platform_settings.upsert({
      where: { key: keyFor(partnerId) },
      create: { id: randomUUID(), key: keyFor(partnerId), value_json: EMPTY_PARTNER_API_SUBSCRIPTION as unknown as Prisma.InputJsonValue, updated_by_id: userId },
      update: {}
    });
    await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${keyFor(partnerId)} FOR UPDATE`;
    const current = await readPartnerApiSubscription(tx, partnerId);
    const next = change(current);
    if (!next) return current;
    await writeSubscription(tx, partnerId, userId, next);
    return next;
  });
}

// ---------- partner ----------

export interface PartnerApiApplicationInput {
  project: unknown;
  planId: unknown;
  site?: unknown;
  contact?: unknown;
  catalogSize?: unknown;
  artistsCount?: unknown;
  monthlyIncome?: unknown;
  distributor?: unknown;
  imprint?: unknown;
  imprintRights?: unknown;
}

const bandOf = (list: ReadonlyArray<{ id: string }>, value: unknown): string | null =>
  typeof value === "string" && list.some((item) => item.id === value) ? value : null;

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : "";
}

/** The partner asks for access. Allowed when he never applied or was rejected. */
export async function applyForPartnerApi(
  prisma: PrismaClient,
  params: { partnerId: string; userId: string; input: PartnerApiApplicationInput; now?: Date }
): Promise<PartnerApiSubscription> {
  const project = typeof params.input.project === "string" ? params.input.project.trim().slice(0, 2000) : "";
  const plan = partnerApiPlan(params.input.planId);
  if (!plan) throw new PartnerApiError("Выберите тариф.");
  if (project.length < 20) throw new PartnerApiError("Расскажите о проекте подробнее — хотя бы пару предложений.");
  const site = clean(params.input.site, 300) || null;
  const contact = clean(params.input.contact, 200) || null;
  const catalogSize = bandOf(PARTNER_API_CATALOG_BANDS, params.input.catalogSize);
  const artistsCount = bandOf(PARTNER_API_ARTIST_BANDS, params.input.artistsCount);
  const monthlyIncome = bandOf(PARTNER_API_INCOME_BANDS, params.input.monthlyIncome);
  const distributor = clean(params.input.distributor, 200) || null;
  if (!catalogSize || !artistsCount || !monthlyIncome) throw new PartnerApiError("Ответьте, сколько у вас релизов, артистов и какой доход — это три клика.");
  const imprint = typeof params.input.imprint === "string" ? params.input.imprint.normalize("NFKC").replace(/ +/gu, " ").trim().slice(0, 80) : "";
  if (!imprint) throw new PartnerApiError("Укажите импринт — название лейбла, под которым релизы выйдут на площадках.");
  if (!validImprintName(imprint)) throw new PartnerApiError("Импринт не подходит: только буквы, цифры, пробел и & ' ( ) . -, без чужих брендов и адресов сайтов.");
  if (params.input.imprintRights !== true) throw new PartnerApiError("Подтвердите, что название принадлежит вам.");
  return updateLocked(prisma, params.partnerId, params.userId, (current) => {
    const status = current.application?.status;
    if (status === "pending") throw new PartnerApiError("Заявка уже на рассмотрении.");
    if (status === "approved") throw new PartnerApiError("Заявка уже одобрена.");
    return {
      ...current,
      application: {
        status: "pending",
        project,
        planId: plan.id,
        site,
        contact,
        catalogSize,
        artistsCount,
        monthlyIncome,
        distributor,
        imprint,
        appliedAt: (params.now ?? new Date()).toISOString(),
        reviewedAt: null,
        rejectReason: null
      }
    };
  });
}

/** The free week: once, after approval, before any payment. */
export async function startPartnerApiTrial(prisma: PrismaClient, params: { partnerId: string; userId: string; now?: Date }): Promise<PartnerApiSubscription> {
  const now = params.now ?? new Date();
  return updateLocked(prisma, params.partnerId, params.userId, (current) => {
    const state = partnerApiAccessState(current, now);
    if (current.trialUntil) throw new PartnerApiError("Пробную неделю уже брали.");
    if (state !== "approved" || current.payments.length) throw new PartnerApiError("Пробная неделя — только после одобрения и до первой оплаты.");
    return { ...current, trialUntil: new Date(now.getTime() + PARTNER_API_TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString() };
  });
}

type PaymentDeps = {
  createPayment: typeof createYooKassaPayment;
  getPayment: (providerPaymentId: string) => Promise<YooKassaPaymentDetails>;
};
const defaultDeps: PaymentDeps = { createPayment: createYooKassaPayment, getPayment: getYooKassaPayment };

/** Creates a YooKassa payment for one plan; returns where to send the partner. */
export async function startPartnerApiPayment(
  prisma: PrismaClient,
  params: { partnerId: string; userId: string; brandName: string; email: string | null; planId: unknown; returnBaseUrl: string; now?: Date },
  deps: PaymentDeps = defaultDeps
): Promise<{ confirmationUrl: string; ref: string }> {
  const plan = partnerApiPlan(params.planId);
  if (!plan) throw new PartnerApiError("Выберите тариф.");
  const now = params.now ?? new Date();
  const current = await readPartnerApiSubscription(prisma, params.partnerId);
  const state = partnerApiAccessState(current, now);
  if (state === "none" || state === "applied" || state === "rejected") throw new PartnerApiError("Оплата откроется после одобрения заявки.");
  if (current.lifetime) throw new PartnerApiError("У вас тариф «Навсегда» — платить больше не нужно.");

  const ref = randomUUID();
  const payment = await deps.createPayment({
    amountRub: plan.priceRub,
    description: `Доступ к API ICECREAMMUSIC — ${plan.title}`,
    returnUrl: `${params.returnBaseUrl.replace(/\/+$/u, "")}/dashboard/partner/api?api_payment=${ref}`,
    customerEmail: params.email ?? undefined,
    idempotenceKey: ref,
    metadata: { purpose: PARTNER_API_PAYMENT_PURPOSE, orderId: ref, partnerId: params.partnerId, planId: plan.id }
  });
  if (!payment.confirmationUrl) throw new PartnerApiError("Не удалось открыть оплату. Попробуйте ещё раз.");

  await updateLocked(prisma, params.partnerId, params.userId, (latest) => ({
    ...latest,
    pendingPayment: { ref, providerPaymentId: payment.providerPaymentId, planId: plan.id, amountRub: plan.priceRub, createdAt: now.toISOString() }
  }));
  return { confirmationUrl: payment.confirmationUrl, ref };
}

export type PartnerApiPaymentOutcome = "applied" | "already_applied" | "not_paid" | "not_found";

/**
 * Applies a paid YooKassa payment once: asks YooKassa itself (never trusts the caller), checks the
 * amount and the partner in the metadata, then extends the paid period. Called by the webhook and
 * when the partner comes back from the payment page.
 */
export async function confirmPartnerApiPayment(
  prisma: PrismaClient,
  params: { providerPaymentId: string; now?: Date },
  deps: PaymentDeps = defaultDeps
): Promise<{ outcome: PartnerApiPaymentOutcome; partnerId: string | null }> {
  const details = await deps.getPayment(params.providerPaymentId);
  const metadata = details.metadata ?? {};
  const partnerId = typeof metadata.partnerId === "string" ? metadata.partnerId : null;
  const plan = partnerApiPlan(metadata.planId);
  if (metadata.purpose !== PARTNER_API_PAYMENT_PURPOSE || !partnerId || !plan) return { outcome: "not_found", partnerId };
  if (!isConfirmedYooKassaPayment(details)) return { outcome: "not_paid", partnerId };
  if (Math.round(Number(details.amountRub) * 100) !== plan.priceRub * 100) {
    console.error("[partner-api] paid amount does not match the plan", { providerPaymentId: params.providerPaymentId, planId: plan.id });
    return { outcome: "not_found", partnerId };
  }

  const now = params.now ?? new Date();
  let applied = false;
  await updateLocked(prisma, partnerId, null, (current) => {
    if (current.payments.some((payment) => payment.providerPaymentId === params.providerPaymentId)) return null;
    applied = true;
    const lifetime = current.lifetime || plan.periodDays === null;
    return {
      ...current,
      planId: lifetime ? "lifetime" : plan.id,
      lifetime,
      paidUntil: lifetime ? current.paidUntil : extendPartnerApiPeriod(current.paidUntil, plan, now),
      payments: [...current.payments, { providerPaymentId: params.providerPaymentId, planId: plan.id, amountRub: plan.priceRub, paidAt: now.toISOString() }],
      pendingPayment: current.pendingPayment?.providerPaymentId === params.providerPaymentId ? null : current.pendingPayment
    };
  });
  return { outcome: applied ? "applied" : "already_applied", partnerId };
}

/** The partner came back from YooKassa with our ref: confirm the payment that ref belongs to. */
export async function confirmPartnerApiPaymentByRef(
  prisma: PrismaClient,
  params: { partnerId: string; ref: string; now?: Date },
  deps: PaymentDeps = defaultDeps
): Promise<PartnerApiPaymentOutcome> {
  const current = await readPartnerApiSubscription(prisma, params.partnerId);
  if (current.pendingPayment?.ref !== params.ref) return "not_found";
  const result = await confirmPartnerApiPayment(prisma, { providerPaymentId: current.pendingPayment.providerPaymentId, now: params.now }, deps);
  return result.partnerId === params.partnerId ? result.outcome : "not_found";
}

// ---------- admin ----------

export interface AdminPartnerApiItem {
  partnerId: string;
  userId: string;
  brandName: string;
  slug: string;
  userName: string;
  userEmail: string;
  subscription: PartnerApiSubscription;
}

/** Every partner that ever applied, newest application first. */
export async function listPartnerApiApplications(db: Db): Promise<AdminPartnerApiItem[]> {
  const rows = await db.platform_settings.findMany({ where: { key: { startsWith: KEY_PREFIX } }, select: { key: true, value_json: true } });
  const subscriptions = rows
    .map((row) => ({ partnerId: row.key.slice(KEY_PREFIX.length), subscription: parsePartnerApiSubscription(row.value_json) }))
    .filter((item) => item.subscription.application);
  if (!subscriptions.length) return [];
  const partners = await db.$queryRawUnsafe<Array<{ id: string; user_id: string; brand_name: string; slug: string; user_name: string | null; user_email: string }>>(
    `SELECT p.id::text AS id, p.user_id::text AS user_id, p.brand_name, p.slug, u.name AS user_name, u.email AS user_email
       FROM icecream.partner_accounts p JOIN icecream."user" u ON u.id = p.user_id
      WHERE p.id::text = ANY($1::text[])`,
    subscriptions.map((item) => item.partnerId)
  );
  const byId = new Map(partners.map((row) => [row.id, row]));
  return subscriptions
    .flatMap((item) => {
      const partner = byId.get(item.partnerId);
      if (!partner) return [];
      return [{
        partnerId: item.partnerId,
        userId: partner.user_id,
        brandName: partner.brand_name,
        slug: partner.slug,
        userName: partner.user_name ?? "",
        userEmail: partner.user_email,
        subscription: item.subscription
      }];
    })
    .sort((a, b) => (b.subscription.application?.appliedAt ?? "").localeCompare(a.subscription.application?.appliedAt ?? ""));
}

export async function countPendingPartnerApiApplications(db: Db): Promise<number> {
  const rows = await db.platform_settings.findMany({ where: { key: { startsWith: KEY_PREFIX } }, select: { value_json: true } });
  return rows.filter((row) => parsePartnerApiSubscription(row.value_json).application?.status === "pending").length;
}

/** Approve or reject a pending application, or keep a note. Returns the new state and whether the decision changed. */
export async function reviewPartnerApiApplication(
  prisma: PrismaClient,
  params: { partnerId: string; adminId: string; decision?: "approve" | "reject"; rejectReason?: unknown; adminNote?: unknown; imprint?: string | null; now?: Date }
): Promise<{ subscription: PartnerApiSubscription; decided: "approved" | "rejected" | null }> {
  let decided: "approved" | "rejected" | null = null;
  const subscription = await updateLocked(prisma, params.partnerId, params.adminId, (current) => {
    if (!current.application) throw new PartnerApiError("Этот партнёр не подавал заявку.");
    const next: PartnerApiSubscription = { ...current };
    if (params.adminNote !== undefined) next.adminNote = clean(params.adminNote, 1000) || null;
    if (params.decision) {
      if (current.application.status !== "pending") throw new PartnerApiError("Решение по этой заявке уже принято.");
      const reason = clean(params.rejectReason, 500) || null;
      if (params.decision === "reject" && !reason) throw new PartnerApiError("Напишите причину отказа — партнёр её увидит.");
      decided = params.decision === "approve" ? "approved" : "rejected";
      next.application = {
        ...current.application,
        status: decided,
        ...(decided === "approved" && params.imprint ? { imprint: params.imprint } : {}),
        reviewedAt: (params.now ?? new Date()).toISOString(),
        rejectReason: decided === "rejected" ? reason : null
      };
    }
    return next;
  });
  return { subscription, decided };
}

/** Who to notify about a partner's subscription (webhook knows only the partner id). */
export async function readPartnerApiContact(
  db: Db,
  partnerId: string
): Promise<{ partnerId: string; userId: string; brandName: string; email: string | null } | null> {
  const rows = await db.$queryRawUnsafe<Array<{ user_id: string; brand_name: string; email: string | null }>>(
    `SELECT p.user_id::text AS user_id, p.brand_name, u.email
       FROM icecream.partner_accounts p JOIN icecream."user" u ON u.id = p.user_id
      WHERE p.id::text = $1 LIMIT 1`,
    partnerId
  );
  const row = rows[0];
  return row ? { partnerId, userId: row.user_id, brandName: row.brand_name, email: row.email } : null;
}

/** Confirms a payment and, the first time it lands, tells the partner and the admins. */
export async function confirmAndNotifyPartnerApiPayment(
  prisma: PrismaClient,
  params: { providerPaymentId: string }
): Promise<PartnerApiPaymentOutcome> {
  const result = await confirmPartnerApiPayment(prisma, params);
  if (result.outcome === "applied" && result.partnerId) {
    const [contact, subscription] = await Promise.all([
      readPartnerApiContact(prisma, result.partnerId),
      readPartnerApiSubscription(prisma, result.partnerId)
    ]);
    const payment = subscription.payments.find((item) => item.providerPaymentId === params.providerPaymentId);
    if (contact && payment) {
      const { notifyPartnerApiPaid } = await import("@/lib/partner-api-notify");
      await notifyPartnerApiPaid({ ...contact, planId: payment.planId, providerPaymentId: params.providerPaymentId }).catch((error) => {
        console.error("[partner-api] paid notification failed", { partnerId: result.partnerId, error });
      });
    }
  }
  return result.outcome;
}

/** The partner came back from the payment page: confirm his pending payment and notify once. */
export async function confirmAndNotifyPartnerApiPaymentByRef(
  prisma: PrismaClient,
  params: { partnerId: string; ref: string }
): Promise<PartnerApiPaymentOutcome> {
  const current = await readPartnerApiSubscription(prisma, params.partnerId);
  const pending = current.pendingPayment;
  if (pending?.ref !== params.ref) {
    // Already applied by the webhook: the pending ref is gone but the payment is in the list.
    return "not_found";
  }
  return confirmAndNotifyPartnerApiPayment(prisma, { providerPaymentId: pending.providerPaymentId });
}

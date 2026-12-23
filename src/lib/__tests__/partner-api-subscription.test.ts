import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import { buildPartnerApiApprovedEmail } from "@/lib/partner-api-notify";
import {
  PARTNER_API_PLANS,
  extendPartnerApiPeriod,
  partnerApiAccessState,
  partnerApiCanSendReleases,
  partnerApiPlatformOpen,
  partnerApiPlan
} from "@/lib/partner-api-plans";
import {
  applyForPartnerApi,
  confirmPartnerApiPayment,
  confirmPartnerApiPaymentByRef,
  PartnerApiError,
  readPartnerApiSubscription,
  reviewPartnerApiApplication,
  startPartnerApiPayment,
  startPartnerApiTrial
} from "@/lib/partner-api-subscription";
import type { YooKassaPaymentDetails } from "@/lib/yookassa";

const DAY = 24 * 60 * 60 * 1000;

/** platform_settings in memory: enough for the subscription service. */
function fakePrisma() {
  const rows = new Map<string, unknown>();
  const settings = {
    findUnique: async ({ where }: { where: { key: string } }) => (rows.has(where.key) ? { value_json: rows.get(where.key) } : null),
    upsert: async ({ where, create, update }: { where: { key: string }; create: { value_json: unknown }; update: { value_json?: unknown } }) => {
      if (!rows.has(where.key)) rows.set(where.key, structuredClone(create.value_json));
      else if (update.value_json !== undefined) rows.set(where.key, structuredClone(update.value_json));
      return {};
    }
  };
  const client = {
    platform_settings: settings,
    $executeRaw: async () => 1,
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(client)
  };
  return { prisma: client as unknown as PrismaClient, rows };
}

function paymentDeps(details: Partial<YooKassaPaymentDetails> & { metadata: Record<string, string> }) {
  const created: Array<Record<string, unknown>> = [];
  return {
    created,
    deps: {
      createPayment: async (params: Parameters<typeof import("@/lib/yookassa").createYooKassaPayment>[0]) => {
        created.push(params as unknown as Record<string, unknown>);
        return { providerPaymentId: "yk-1", status: "pending" as const, confirmationUrl: "https://yoomoney.example/pay", expiresAt: undefined };
      },
      getPayment: async (providerPaymentId: string): Promise<YooKassaPaymentDetails> => ({
        providerPaymentId,
        status: "succeeded",
        paid: true,
        amountRub: 1499,
        currency: "RUB",
        rawStatus: "succeeded",
        cancellationReason: null,
        confirmationUrl: null,
        ...details
      })
    }
  };
}

const PARTNER = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const ADMIN = "33333333-3333-4333-8333-333333333333";
const project = "Лейбл из Казани, 40 артистов, хотим свой сайт с загрузкой релизов.";
const BANDS = { catalogSize: "50-500", artistsCount: "20-100", monthlyIncome: "10k-100k", imprint: "Northline Records", imprintRights: true };

test("tariffs: 1 499 and 5 999 keep 90%, the one-off 49 999 keeps 95%", () => {
  assert.deepEqual(
    PARTNER_API_PLANS.map((plan) => [plan.id, plan.priceRub, plan.royaltyPercent, plan.periodDays]),
    [["monthly", 1499, 90, 30], ["yearly", 5999, 90, 365], ["lifetime", 49999, 95, null]]
  );
  assert.equal(partnerApiPlan("nope"), null);
});

test("access states: active → 3 grace days → frozen; lifetime never ends", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  const approved = { application: { status: "approved" as const, project, planId: null, site: null, contact: null, catalogSize: null, artistsCount: null, monthlyIncome: null, distributor: null, imprint: null, appliedAt: "", reviewedAt: "", rejectReason: null }, planId: null, paidUntil: null, lifetime: false, trialUntil: null, payments: [], pendingPayment: null, adminNote: null };
  assert.equal(partnerApiAccessState({ ...approved, application: null }, now), "none");
  assert.equal(partnerApiAccessState({ ...approved, application: { ...approved.application, status: "pending" } }, now), "applied");
  assert.equal(partnerApiAccessState(approved, now), "approved");
  const until = (offsetDays: number) => ({ ...approved, planId: "monthly" as const, paidUntil: new Date(now.getTime() + offsetDays * DAY).toISOString() });
  assert.equal(partnerApiAccessState(until(1), now), "active");
  assert.equal(partnerApiAccessState(until(-2.9), now), "grace");
  assert.equal(partnerApiAccessState(until(-3.1), now), "frozen");
  assert.equal(partnerApiAccessState({ ...until(-400), lifetime: true }, now), "active");
  assert.equal(partnerApiCanSendReleases("grace"), true);
  assert.equal(partnerApiCanSendReleases("frozen"), false);
  // the free week: the platform is open, delivery waits for payment; an unpaid end freezes it
  assert.equal(partnerApiAccessState({ ...approved, trialUntil: new Date(now.getTime() + DAY).toISOString() }, now), "trial");
  assert.equal(partnerApiAccessState({ ...approved, trialUntil: new Date(now.getTime() - DAY).toISOString() }, now), "frozen");
  assert.equal(partnerApiCanSendReleases("trial"), false);
  assert.equal(partnerApiPlatformOpen("trial"), true);
});

test("the free week: once, only after approval and before any payment", async () => {
  const { prisma } = fakePrisma();
  const bands = { catalogSize: "50-500", artistsCount: "5-20", monthlyIncome: "new" };
  await assert.rejects(applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "monthly" } }), /три клика/);
  await assert.rejects(applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "monthly", ...bands } }), /Укажите импринт/);
  await assert.rejects(applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "monthly", ...bands, imprint: "ICECREAMMUSIC Records", imprintRights: true } }), /не подходит/);
  await assert.rejects(applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "monthly", ...bands, imprint: "Northline Records" } }), /Подтвердите/);
  await applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "monthly", ...bands, distributor: "сами", imprint: "  Northline   Records ", imprintRights: true } });
  assert.equal((await readPartnerApiSubscription(prisma, PARTNER)).application?.catalogSize, "50-500");
  assert.equal((await readPartnerApiSubscription(prisma, PARTNER)).application?.imprint, "Northline Records");
  await assert.rejects(startPartnerApiTrial(prisma, { partnerId: PARTNER, userId: USER }), /после одобрения/);
  await reviewPartnerApiApplication(prisma, { partnerId: PARTNER, adminId: ADMIN, decision: "approve" });
  const now = new Date("2027-01-10T12:00:00Z");
  const trial = await startPartnerApiTrial(prisma, { partnerId: PARTNER, userId: USER, now });
  assert.equal(trial.trialUntil, "2027-01-17T12:00:00.000Z");
  assert.equal(partnerApiAccessState(trial, now), "trial");
  await assert.rejects(startPartnerApiTrial(prisma, { partnerId: PARTNER, userId: USER, now }), /уже брали/);
});

test("renewal counts from the current end while it is ahead, otherwise from today", () => {
  const now = new Date("2027-01-10T00:00:00Z");
  const monthly = partnerApiPlan("monthly")!;
  assert.equal(extendPartnerApiPeriod("2027-01-20T00:00:00.000Z", monthly, now), "2027-02-19T00:00:00.000Z");
  assert.equal(extendPartnerApiPeriod("2026-12-01T00:00:00.000Z", monthly, now), "2027-02-09T00:00:00.000Z");
  assert.equal(extendPartnerApiPeriod(null, partnerApiPlan("lifetime")!, now), null);
});

test("apply → no payment before approval → approve → pay → applied once", async () => {
  const { prisma } = fakePrisma();
  const now = new Date("2027-01-10T00:00:00Z");
  await assert.rejects(applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project: "коротко", planId: "monthly" } }), PartnerApiError);
  await applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "monthly", site: " northline.ru ", contact: "@north", ...BANDS }, now });
  await assert.rejects(applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "monthly", ...BANDS } }), /рассмотрении/);

  const { deps, created } = paymentDeps({ metadata: { purpose: "partner_api_subscription", partnerId: PARTNER, planId: "monthly" } });
  const payParams = { partnerId: PARTNER, userId: USER, brandName: "Northline", email: "p@example.test", planId: "monthly", returnBaseUrl: "https://www.icecreammusic.net/", now };
  await assert.rejects(startPartnerApiPayment(prisma, payParams, deps), /после одобрения/);

  const reviewed = await reviewPartnerApiApplication(prisma, { partnerId: PARTNER, adminId: ADMIN, decision: "approve", now });
  assert.equal(reviewed.decided, "approved");
  await assert.rejects(reviewPartnerApiApplication(prisma, { partnerId: PARTNER, adminId: ADMIN, decision: "reject", rejectReason: "x" }), /уже принято/);

  const started = await startPartnerApiPayment(prisma, payParams, deps);
  assert.equal(started.confirmationUrl, "https://yoomoney.example/pay");
  assert.equal(created[0].amountRub, 1499);
  assert.match(String(created[0].returnUrl), /^https:\/\/www\.icecreammusic\.net\/dashboard\/partner\/api\?api_payment=/);
  assert.deepEqual(created[0].metadata, { purpose: "partner_api_subscription", orderId: started.ref, partnerId: PARTNER, planId: "monthly" });

  assert.equal(await confirmPartnerApiPaymentByRef(prisma, { partnerId: PARTNER, ref: "wrong" }, deps), "not_found");
  assert.equal(await confirmPartnerApiPaymentByRef(prisma, { partnerId: PARTNER, ref: started.ref, now }, deps), "applied");
  // The webhook arrives after the return page: nothing is added twice.
  assert.deepEqual(await confirmPartnerApiPayment(prisma, { providerPaymentId: "yk-1", now }, deps), { outcome: "already_applied", partnerId: PARTNER });

  const subscription = await readPartnerApiSubscription(prisma, PARTNER);
  assert.equal(subscription.payments.length, 1);
  assert.equal(subscription.pendingPayment, null);
  assert.equal(subscription.paidUntil, new Date(now.getTime() + 30 * DAY).toISOString());
  assert.equal(subscription.application?.site, "northline.ru");
  assert.equal(subscription.application?.planId, "monthly");
  assert.equal(partnerApiAccessState(subscription, now), "active");
});

test("unpaid, wrong amount or a foreign payment is never applied", async () => {
  const { prisma } = fakePrisma();
  await applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "yearly", ...BANDS } });
  await reviewPartnerApiApplication(prisma, { partnerId: PARTNER, adminId: ADMIN, decision: "approve" });
  const meta = { purpose: "partner_api_subscription", partnerId: PARTNER, planId: "yearly" };
  assert.equal((await confirmPartnerApiPayment(prisma, { providerPaymentId: "a" }, paymentDeps({ metadata: meta, status: "pending", paid: false, amountRub: 5999 }).deps)).outcome, "not_paid");
  assert.equal((await confirmPartnerApiPayment(prisma, { providerPaymentId: "b" }, paymentDeps({ metadata: meta, amountRub: 1499 }).deps)).outcome, "not_found");
  assert.equal((await confirmPartnerApiPayment(prisma, { providerPaymentId: "c" }, paymentDeps({ metadata: { ...meta, purpose: "ai_tokens" }, amountRub: 5999 }).deps)).outcome, "not_found");
  assert.equal((await readPartnerApiSubscription(prisma, PARTNER)).payments.length, 0);
});

test("lifetime: one payment, no end date, no further payments", async () => {
  const { prisma } = fakePrisma();
  await applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "yearly", ...BANDS } });
  await reviewPartnerApiApplication(prisma, { partnerId: PARTNER, adminId: ADMIN, decision: "approve" });
  const { deps } = paymentDeps({ metadata: { purpose: "partner_api_subscription", partnerId: PARTNER, planId: "lifetime" }, amountRub: 49999 });
  assert.equal((await confirmPartnerApiPayment(prisma, { providerPaymentId: "life" }, deps)).outcome, "applied");
  const subscription = await readPartnerApiSubscription(prisma, PARTNER);
  assert.equal(subscription.lifetime, true);
  assert.equal(subscription.planId, "lifetime");
  assert.equal(partnerApiAccessState(subscription, new Date("2040-01-01")), "active");
  await assert.rejects(
    startPartnerApiPayment(prisma, { partnerId: PARTNER, userId: USER, brandName: "N", email: null, planId: "monthly", returnBaseUrl: "https://x" }, deps),
    /Навсегда/
  );
});

test("rejection needs a reason the partner sees, and the partner may apply again", async () => {
  const { prisma } = fakePrisma();
  await applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "yearly", ...BANDS } });
  await assert.rejects(reviewPartnerApiApplication(prisma, { partnerId: PARTNER, adminId: ADMIN, decision: "reject" }), /причину/);
  const { decided, subscription } = await reviewPartnerApiApplication(prisma, { partnerId: PARTNER, adminId: ADMIN, decision: "reject", rejectReason: "Нет сайта и артистов" });
  assert.equal(decided, "rejected");
  assert.equal(subscription.application?.rejectReason, "Нет сайта и артистов");
  await applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "yearly", ...BANDS } });
  assert.equal(partnerApiAccessState(await readPartnerApiSubscription(prisma, PARTNER)), "applied");
});

test("application needs a tariff", async () => {
  const { prisma } = fakePrisma();
  await assert.rejects(applyForPartnerApi(prisma, { partnerId: PARTNER, userId: USER, input: { project, planId: "weekly" } }), /тариф/);
});

test("approval letter names the chosen tariff and carries all three with the link", () => {
  const letter = buildPartnerApiApprovedEmail({ brandName: "Northline <b>", planId: "yearly", url: "https://www.icecreammusic.net/dashboard/partner/api" });
  assert.ok(letter.text.includes("Вы выбрали тариф «Годовой» — 5 999 ₽ в год"));
  for (const needle of ["1 499 ₽ в месяц", "5 999 ₽ в год", "49 999 ₽ один раз", "90%", "95%", "/dashboard/partner/api"]) {
    assert.ok(letter.text.includes(needle), needle);
    assert.ok(letter.html.includes(needle), needle);
  }
  assert.ok(letter.html.includes("Northline &lt;b&gt;"));
});

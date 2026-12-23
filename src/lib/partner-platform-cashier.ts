import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  PartnerPlatformError,
  readPartnerPlatformSettings,
  sealPartnerSecret,
  unsealPartnerSecret,
  updatePartnerPlatformSettings,
  type PartnerCashierProvider,
  type PartnerPlatformCashier
} from "@/lib/partner-platform";
import { readPartnerPlatformMark, withPartnerPlatformMark } from "@/lib/partner-platform-release";
import {
  CASHIER_PROVIDERS,
  type CashierKeys,
  type CashierProvider,
  type OnlineCashier
} from "@/lib/partner-platform-cashier-providers";

/**
 * The partner's own cashier: artists pay the partner (ЮKassa, Т-Касса, Robokassa, or by his
 * requisites without a cashier); we never hold that money. We create the payment with the
 * partner's keys and ask his cashier whether it is paid; a manual payment the partner confirms himself.
 */
export const PARTNER_PLATFORM_PAYMENT_PURPOSE = "partner_platform_release";

type CashierDeps = { provider?: CashierProvider };

function providerFor(cashier: PartnerPlatformCashier, deps: CashierDeps): CashierProvider {
  if (deps.provider) return deps.provider;
  if (cashier.provider === "manual") throw new PartnerPlatformError("Лейбл принимает оплату по реквизитам.");
  return CASHIER_PROVIDERS[cashier.provider as OnlineCashier];
}

/** Where the partner points notifications of his cashier (ЮKassa, Т-Касса, Robokassa Result URL). */
export function partnerPlatformWebhookPath(partnerId: string): string {
  return `/api/payments/partner-platform/${partnerId}`;
}

export function cashierKeys(partnerId: string, cashier: PartnerPlatformCashier): CashierKeys {
  return {
    login: cashier.shopId,
    secret: unsealPartnerSecret(partnerId, cashier.secretSealed),
    secret2: cashier.secret2Sealed ? unsealPartnerSecret(partnerId, cashier.secret2Sealed) : null
  };
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export async function connectPartnerCashier(
  prisma: PrismaClient,
  params: { partnerId: string; userId: string; provider: unknown; login?: unknown; secret?: unknown; secret2?: unknown; instructions?: unknown; now?: Date },
  deps: CashierDeps = {}
): Promise<void> {
  const provider: PartnerCashierProvider =
    params.provider === "tbank" || params.provider === "robokassa" || params.provider === "manual" ? params.provider : "yookassa";
  const connectedAt = (params.now ?? new Date()).toISOString();
  if (provider === "manual") {
    const instructions = text(params.instructions).slice(0, 1500);
    if (instructions.length < 10) throw new PartnerPlatformError("Напишите, как артисту заплатить: карта, реквизиты или ссылка на оплату.");
    await updatePartnerPlatformSettings(prisma, params.partnerId, params.userId, (current) => ({
      ...current,
      cashier: { provider, shopId: "", secretSealed: "", secret2Sealed: null, instructions, connectedAt }
    }));
    return;
  }
  const login = text(params.login);
  const secret = text(params.secret);
  const secret2 = text(params.secret2) || null;
  if (provider === "yookassa") {
    if (!/^\d{3,12}$/u.test(login)) throw new PartnerPlatformError("shopId — это число из настроек магазина ЮKassa.");
    if (!/^(live|test)_[A-Za-z0-9_-]{10,}$/u.test(secret)) throw new PartnerPlatformError("Секретный ключ начинается с live_ или test_.");
  } else if (provider === "tbank") {
    if (!/^[A-Za-z0-9_-]{6,40}$/u.test(login)) throw new PartnerPlatformError("TerminalKey — из личного кабинета Т-Бизнеса, раздел «Магазины → Терминалы».");
    if (secret.length < 6) throw new PartnerPlatformError("Впишите пароль терминала.");
  } else {
    if (!/^[A-Za-z0-9_.-]{2,60}$/u.test(login)) throw new PartnerPlatformError("Идентификатор магазина Robokassa — латиницей, как в кабинете.");
    if (secret.length < 6 || !secret2 || secret2.length < 6) throw new PartnerPlatformError("Впишите пароль №1 и пароль №2 из технических настроек Robokassa.");
  }
  const keys: CashierKeys = { login, secret, secret2 };
  const check = deps.provider ?? CASHIER_PROVIDERS[provider];
  if (!(await check.check(keys).catch(() => false))) {
    throw new PartnerPlatformError("Касса не приняла эти данные. Проверьте их и попробуйте ещё раз.");
  }
  await updatePartnerPlatformSettings(prisma, params.partnerId, params.userId, (current) => ({
    ...current,
    cashier: {
      provider,
      shopId: login,
      secretSealed: sealPartnerSecret(params.partnerId, secret),
      secret2Sealed: secret2 ? sealPartnerSecret(params.partnerId, secret2) : null,
      instructions: null,
      connectedAt
    }
  }));
}

export async function disconnectPartnerCashier(prisma: PrismaClient, params: { partnerId: string; userId: string }): Promise<void> {
  await updatePartnerPlatformSettings(prisma, params.partnerId, params.userId, (current) => ({ ...current, cashier: null }));
}

async function findAwaitingRelease(prisma: PrismaClient, params: { partnerId: string; artistUserId: string; releaseId: string }) {
  const release = await prisma.release.findFirst({ where: { id: params.releaseId, userId: params.artistUserId }, select: { id: true, title: true, roles: true } });
  const mark = release ? readPartnerPlatformMark(release.roles) : null;
  if (!release || !mark || mark.partnerId !== params.partnerId) throw new PartnerPlatformError("Релиз не найден.");
  if (mark.state !== "awaiting_payment") throw new PartnerPlatformError("Этот релиз не ждёт оплаты.");
  return { release, mark };
}

/** The artist pays the partner online for one release waiting for payment. */
export async function startArtistReleasePayment(
  prisma: PrismaClient,
  params: { partnerId: string; artistUserId: string; artistEmail: string | null; releaseId: string; returnBaseUrl: string },
  deps: CashierDeps = {}
): Promise<{ confirmationUrl: string }> {
  const settings = await readPartnerPlatformSettings(prisma, params.partnerId);
  if (!settings.cashier) throw new PartnerPlatformError("Лейбл ещё не подключил оплату.");
  const provider = providerFor(settings.cashier, deps);
  const { release, mark } = await findAwaitingRelease(prisma, params);

  const ref = randomUUID();
  const base = params.returnBaseUrl.replace(/\/+$/u, "");
  const payment = await provider.create({
    keys: cashierKeys(params.partnerId, settings.cashier),
    amountRub: mark.priceRub,
    description: `Выпуск релиза «${release.title}»`.slice(0, 128),
    returnUrl: `${base}/dashboard/label?pay=${ref}`,
    notificationUrl: `${base}${partnerPlatformWebhookPath(params.partnerId)}`,
    email: params.artistEmail,
    ref,
    releaseId: release.id,
    partnerId: params.partnerId,
    purpose: PARTNER_PLATFORM_PAYMENT_PURPOSE
  });
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM icecream.release WHERE id = ${release.id}::uuid FOR UPDATE`;
    const latest = await tx.release.findUnique({ where: { id: release.id }, select: { roles: true } });
    const latestMark = readPartnerPlatformMark(latest?.roles);
    if (!latestMark || latestMark.state !== "awaiting_payment") return;
    await tx.release.update({
      where: { id: release.id },
      data: {
        roles: withPartnerPlatformMark(latest?.roles, {
          ...latestMark,
          pendingPayment: { ref, providerPaymentId: payment.providerPaymentId, amountRub: latestMark.priceRub, createdAt: new Date().toISOString() }
        }) as Prisma.InputJsonValue
      }
    });
  });
  return { confirmationUrl: payment.confirmationUrl };
}

/** Without a cashier: the artist says he paid by the label's requisites; the label confirms it. */
export async function claimManualReleasePayment(
  prisma: PrismaClient,
  params: { partnerId: string; artistUserId: string; releaseId: string; now?: Date }
): Promise<{ title: string }> {
  const settings = await readPartnerPlatformSettings(prisma, params.partnerId);
  if (settings.cashier?.provider !== "manual") throw new PartnerPlatformError("Этот лейбл принимает оплату онлайн.");
  const { release } = await findAwaitingRelease(prisma, params);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM icecream.release WHERE id = ${release.id}::uuid FOR UPDATE`;
    const latest = await tx.release.findUnique({ where: { id: release.id }, select: { roles: true } });
    const latestMark = readPartnerPlatformMark(latest?.roles);
    if (!latestMark || latestMark.state !== "awaiting_payment") return;
    await tx.release.update({
      where: { id: release.id },
      data: { roles: withPartnerPlatformMark(latest?.roles, { ...latestMark, manualClaimAt: (params.now ?? new Date()).toISOString() }) as Prisma.InputJsonValue }
    });
  });
  return { title: release.title };
}

/** The label saw the money on his account: the release goes to his check. */
export async function confirmManualReleasePayment(
  prisma: PrismaClient,
  params: { partnerId: string; releaseId: string; now?: Date }
): Promise<{ title: string; artistUserId: string }> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM icecream.release WHERE id = ${params.releaseId}::uuid FOR UPDATE`;
    const release = await tx.release.findUnique({ where: { id: params.releaseId }, select: { title: true, roles: true } });
    const mark = release ? readPartnerPlatformMark(release.roles) : null;
    if (!release || !mark || mark.partnerId !== params.partnerId) throw new PartnerPlatformError("Релиз не найден.");
    if (mark.state !== "awaiting_payment") throw new PartnerPlatformError("Этот релиз не ждёт оплаты.");
    await tx.release.update({
      where: { id: params.releaseId },
      data: {
        roles: withPartnerPlatformMark(release.roles, {
          ...mark,
          state: "review",
          paid: { providerPaymentId: `manual-${randomUUID()}`, amountRub: mark.priceRub, paidAt: (params.now ?? new Date()).toISOString() },
          pendingPayment: null,
          manualClaimAt: null
        }) as Prisma.InputJsonValue
      }
    });
    return { title: release.title, artistUserId: mark.artistUserId };
  });
}

export type ArtistPaymentOutcome = "applied" | "already_applied" | "not_paid" | "not_found";

async function releaseIdByRef(prisma: PrismaClient, partnerId: string, ref: string): Promise<string | null> {
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id::text AS id FROM icecream.release
      WHERE roles->'partnerPlatform'->>'partnerId' = $1 AND roles->'partnerPlatform'->'pendingPayment'->>'ref' = $2 LIMIT 1`,
    partnerId,
    ref
  );
  return rows[0]?.id ?? null;
}

/**
 * Applies a payment of the partner's cashier once, after asking that cashier: the release
 * becomes paid and goes to the partner's check. A notification body is never trusted.
 */
export async function confirmArtistReleasePayment(
  prisma: PrismaClient,
  params: { partnerId: string; providerPaymentId: string; releaseId?: string | null; ref?: string | null; now?: Date },
  deps: CashierDeps = {}
): Promise<{ outcome: ArtistPaymentOutcome; releaseId: string | null; title: string | null }> {
  const none = { outcome: "not_found" as const, releaseId: null, title: null };
  const settings = await readPartnerPlatformSettings(prisma, params.partnerId);
  if (!settings.cashier || settings.cashier.provider === "manual") return none;
  const state = await providerFor(settings.cashier, deps).state({ keys: cashierKeys(params.partnerId, settings.cashier), providerPaymentId: params.providerPaymentId });
  if (state.partnerId && state.partnerId !== params.partnerId) return none;
  const ref = state.ref ?? params.ref ?? null;
  const releaseId = params.releaseId ?? state.releaseId ?? (ref ? await releaseIdByRef(prisma, params.partnerId, ref) : null);
  if (!releaseId) return none;
  if (!state.paid) return { outcome: "not_paid", releaseId, title: null };

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM icecream.release WHERE id = ${releaseId}::uuid FOR UPDATE`;
    const release = await tx.release.findUnique({ where: { id: releaseId }, select: { title: true, roles: true } });
    const mark = release ? readPartnerPlatformMark(release.roles) : null;
    if (!release || !mark || mark.partnerId !== params.partnerId) return none;
    if (mark.paid?.providerPaymentId === params.providerPaymentId) return { outcome: "already_applied" as const, releaseId, title: release.title };
    if (mark.paid || mark.state !== "awaiting_payment") return { outcome: "already_applied" as const, releaseId, title: release.title };
    // Only the payment we opened for this release (or one whose own marks name it) counts.
    if (mark.pendingPayment?.providerPaymentId !== params.providerPaymentId && state.releaseId !== releaseId) return none;
    if (state.amountRub === null || Math.abs(state.amountRub - mark.priceRub) > 0.001) {
      console.error("[partner-platform] paid amount does not match the release price", { releaseId, providerPaymentId: params.providerPaymentId });
      return none;
    }
    await tx.release.update({
      where: { id: releaseId },
      data: {
        roles: withPartnerPlatformMark(release.roles, {
          ...mark,
          state: "review",
          paid: { providerPaymentId: params.providerPaymentId, amountRub: mark.priceRub, paidAt: (params.now ?? new Date()).toISOString() },
          pendingPayment: null,
          manualClaimAt: null
        }) as Prisma.InputJsonValue
      }
    });
    return { outcome: "applied" as const, releaseId, title: release.title };
  });
}

/** The notification may be late or lost: on the artist's visit we ask the partner's cashier ourselves. */
export async function recheckArtistPendingPayments(
  prisma: PrismaClient,
  params: { partnerId: string; releases: Array<{ id: string; pendingProviderPaymentId: string | null; pendingCreatedAt: string | null }>; now?: Date }
): Promise<string[]> {
  const now = (params.now ?? new Date()).getTime();
  const applied: string[] = [];
  for (const release of params.releases) {
    if (!release.pendingProviderPaymentId || !release.pendingCreatedAt) continue;
    if (now - new Date(release.pendingCreatedAt).getTime() > 24 * 60 * 60 * 1000) continue;
    const result = await confirmArtistReleasePayment(prisma, {
      partnerId: params.partnerId,
      providerPaymentId: release.pendingProviderPaymentId,
      releaseId: release.id
    }).catch((error) => {
      console.error("[partner-platform] payment re-check failed", { releaseId: release.id, error });
      return null;
    });
    if (result?.outcome === "applied" && result.releaseId) applied.push(result.releaseId);
  }
  return applied;
}

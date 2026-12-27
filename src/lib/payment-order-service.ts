import type { Prisma, PrismaClient } from "@prisma/client";

import {
  activateAiStudioSystemStatus,
  createAiStudioActivationNotification,
  getAiStudioSystemStatus,
  getOrderPaymentStatus,
  listPreparingAiTokenOrders,
  readAiTokenTotalFromOrderMetadata,
  setAiStudioSystemStatus,
  setOrderPaymentStatus,
  transitionOrderPaymentStatus,
  zeroAiPendingTokenBalances,
  summarizePendingAiTokens,
  decreaseAiPendingTokenBalance
} from "@/lib/ai-studio-activation";
import {
  grantAiTokensForPaidPackage,
  grantAiTokensForSubscriptionBonus,
  queueAiTokensForPaidPackage,
  queueAiTokensForSubscriptionBonus
} from "@/lib/ai-token-service";
import { getAiStudioSubscriptionBonusTokensByTariffId } from "@/lib/ai-studio";
import {
  buildStandalonePaymentUsage,
  mergeReleaseRolesPaymentUsage
} from "@/lib/release-quota";
import {
  countReleaseExtras,
  readPendingExtrasSupplement,
  withExtrasSupplementPaid,
  withPaidExtras
} from "@/lib/release-extras-supplement";
import { RELEASE_PRICING_TRACK_SELECT } from "@/lib/release-pricing";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { withReleaseTimelineStamp } from "@/lib/release-timeline";
import { readReleaseDelivery } from "@/lib/release-delivery";
import { notifyAdminAiTokensWaiting, sendTelegramMessage } from "@/lib/telegram-notifier";
import { notifyReleaseSubmitted } from "@/lib/release-submitted-notice";
import { normalizeSubscriptionBillingPeriod } from "@/lib/subscription-billing";
import { grantSubscriptionFromConfirmedPayment } from "@/lib/subscription-payment-service";
import { recordReferralPayment } from "@/lib/referrals";
import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import {
  classifyReleaseOrderPayment,
  describeSurplusCoverage,
  ORDER_SURPLUS_KEY
} from "@/lib/release-order-surplus";
import { attachVideoShot, notifyVideoShotWaiting, readVideoShotUpload, VIDEO_SHOT_ORDER_PURPOSE } from "@/lib/video-shot-attach";
import { sendAiTokensCreditedEmail, sendAiTokensPendingEmail } from "@/lib/user-event-email";
import {
  getYooKassaPayment,
  getYooKassaPaymentStatus,
  isConfirmedYooKassaPayment,
  type YooKassaPaymentDetails,
  type YooKassaPaymentStatus
} from "@/lib/yookassa";

type OrderType = "subscription" | "release";

interface PaymentOrderResult {
  ok: boolean;
  status: YooKassaPaymentStatus | "not_found" | "already_confirmed" | "preparing";
  applied: boolean;
  orderId?: string;
  aiStudioStatus?: "preparing" | "active";
  paymentSummary?: {
    packageName: string;
    baseTokens: number;
    bonusTokens: number;
    totalTokens: number;
  } | null;
  cancellationReason?: string | null;
  error?: string;
}

function readMetadata(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function markSubmittedToModeration(value: unknown): Prisma.InputJsonValue {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { submittedToModeration: true } as Prisma.InputJsonValue;
  }
  return {
    ...(value as Record<string, unknown>),
    submittedToModeration: true
  } as Prisma.InputJsonValue;
}

function mapTariffToSubscribeLevel(value: unknown): "standard" | "professional" | "enterprise" {
  const tariff = typeof value === "string" ? value.trim().toLowerCase() : "standard";
  if (tariff === "enterprise") return "enterprise";
  if (tariff === "pro") return "professional";
  return "standard";
}

function readProviderPaymentId(metadata: unknown): string | null {
  const payload = readMetadata(metadata);
  const providerPaymentId = payload.providerPaymentId;
  if (typeof providerPaymentId !== "string") return null;
  const normalized = providerPaymentId.trim();
  return normalized.length > 0 ? normalized : null;
}

function readExpectedAmountRub(metadata: unknown): number | null {
  const payload = readMetadata(metadata);
  const value = payload.amountRub;
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return Math.round(parsed);
  }
  return null;
}

function assertVerifiedPaymentMatchesOrder(params: {
  orderId: string;
  metadata: unknown;
  payment: YooKassaPaymentDetails;
}) {
  const storedProviderPaymentId = readProviderPaymentId(params.metadata);
  if (storedProviderPaymentId && storedProviderPaymentId !== params.payment.providerPaymentId) {
    throw new Error(`YooKassa payment mismatch for order ${params.orderId}: provider payment id differs.`);
  }

  const providerOrderId = params.payment.metadata.orderId?.trim();
  if (providerOrderId && providerOrderId !== params.orderId) {
    throw new Error(`YooKassa payment mismatch for order ${params.orderId}: provider metadata orderId differs.`);
  }

  const expectedAmountRub = readExpectedAmountRub(params.metadata);
  if (expectedAmountRub != null && params.payment.amountRub != null && expectedAmountRub !== params.payment.amountRub) {
    throw new Error(
      `YooKassa payment mismatch for order ${params.orderId}: expected ${expectedAmountRub} RUB, received ${params.payment.amountRub} RUB.`
    );
  }
}

async function verifyConfirmedYooKassaPaymentForOrder(params: {
  orderId: string;
  metadata: unknown;
  providerPaymentId?: string | null;
}): Promise<YooKassaPaymentDetails> {
  const providerPaymentId = params.providerPaymentId?.trim() || readProviderPaymentId(params.metadata);
  if (!providerPaymentId) {
    throw new Error(`Provider payment id is missing for order ${params.orderId}.`);
  }

  const payment = await getYooKassaPayment(providerPaymentId);
  assertVerifiedPaymentMatchesOrder({
    orderId: params.orderId,
    metadata: params.metadata,
    payment
  });
  return payment;
}

function readAiTokenPaymentSummary(metadata: unknown): PaymentOrderResult["paymentSummary"] {
  const payload = readMetadata(metadata);
  if (payload.purpose !== "ai_tokens") {
    return null;
  }

  const packageName =
    typeof payload.packageName === "string" && payload.packageName.trim().length > 0
      ? payload.packageName.trim()
      : "AI-токены";
  const baseTokens = Math.max(0, Math.trunc(Number(payload.tokenAmount ?? 0)));
  const bonusTokens = Math.max(0, Math.trunc(Number(payload.bonusTokens ?? 0)));
  const totalTokens = baseTokens + bonusTokens;

  return {
    packageName,
    baseTokens,
    bonusTokens,
    totalTokens
  };
}

function readSubscriptionPaymentSummary(metadata: unknown): PaymentOrderResult["paymentSummary"] {
  const payload = readMetadata(metadata);
  const tariffId = typeof payload.tariffId === "string" ? payload.tariffId.trim().toLowerCase() : "standard";
  const billingPeriod = normalizeSubscriptionBillingPeriod(payload.billingPeriod);
  const bonusTokens = getAiStudioSubscriptionBonusTokensByTariffId(tariffId, billingPeriod);
  if (bonusTokens <= 0) {
    return null;
  }

  const packageName =
    tariffId === "enterprise"
      ? "Подписка ENTERPRISE"
      : tariffId === "pro"
        ? "Подписка PRO"
        : "Подписка STANDARD";

  return {
    packageName,
    baseTokens: bonusTokens,
    bonusTokens: 0,
    totalTokens: bonusTokens
  };
}

/** Tells the admin bot that paid tokens wait for the studio launch. Never fails the payment. */
async function notifyAdminAboutWaitingTokens(params: {
  prisma: PrismaClient;
  artistName: string | null | undefined;
  orderTitle: string;
  tokens: number;
}): Promise<void> {
  if (params.tokens <= 0) return;
  try {
    const waiting = await summarizePendingAiTokens(params.prisma);
    await notifyAdminAiTokensWaiting({
      artistName: params.artistName?.trim() || "без имени",
      orderTitle: params.orderTitle,
      tokens: params.tokens,
      waitingArtists: waiting.artists,
      waitingTokens: waiting.tokens
    });
  } catch (error) {
    console.error("[ai-tokens] admin waiting notification failed", { error });
  }
}

async function readOrderUserProfile(prisma: PrismaClient, userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      name: true
    }
  });
}

// A friend invited by a link becomes "paying": the inviter's bonus is scheduled. Never blocks the payment.
async function recordReferralPaymentSafely(
  prisma: PrismaClient,
  order: { id: string; userId: string; type: OrderType; metadata: unknown }
): Promise<void> {
  try {
    await recordReferralPayment(prisma, order);
  } catch (error) {
    console.error("[referrals] payment record failed", { orderId: order.id, error });
  }
}

/** A payment that came on top of an already covered release: the admins refund it by hand. */
async function notifyAdminsSurplusReleasePayment(
  prisma: PrismaClient,
  params: {
    orderId: string;
    releaseId: string;
    releaseTitle: string;
    amountRub: number | null;
    providerPaymentId: string | null;
    coveredBy: string;
  }
): Promise<void> {
  const amount = params.amountRub != null ? `${params.amountRub} ₽` : "сумма не указана";
  const message =
    `Лишняя оплата релиза «${params.releaseTitle}»: ${amount}. Релиз уже был покрыт ${describeSurplusCoverage(params.coveredBy)}. ` +
    `Проверьте и верните деньги в YooKassa (платёж ${params.providerPaymentId ?? "?"}, заказ ${params.orderId}).`;
  console.warn("[release:pay] surplus payment", params);
  try {
    await sendTelegramMessage(`⚠️ ${message}`);
  } catch (error) {
    console.error("[telegram] surplus payment notification failed", { orderId: params.orderId, error });
  }
  try {
    const admins = await prisma.user.findMany({ where: { isAdmin: true }, select: { id: true } });
    await Promise.all(
      admins.map((admin) =>
        deliverUserNotificationSafely(prisma, {
          id: `release-surplus-payment-${params.orderId}-${admin.id}`,
          userId: admin.id,
          kind: "release_surplus_payment",
          title: "Лишняя оплата релиза",
          message,
          href: `/admin/releases/${params.releaseId}`,
          sourceType: "release",
          sourceId: params.releaseId,
          sendEmail: false,
          resetReadState: true
        })
      )
    );
  } catch (error) {
    console.error("[release:pay] surplus admin notification failed", { orderId: params.orderId, error });
  }
}

/** 150 ₽ for a video shot of a released track: the file waiting on the order goes on the track. */
async function applyVideoShotOrder(
  prisma: PrismaClient,
  order: { id: string; userId: string; type: OrderType; metadata: unknown }
): Promise<void> {
  const applied = await prisma.$transaction(async (tx) => {
    // The webhook, the return page and the timer may bring the same payment: only one applies it.
    // The file is read here: the artist may have picked another one while the invoice was open.
    await tx.$executeRaw`SELECT id FROM icecream.orders WHERE id = ${order.id}::uuid FOR UPDATE`;
    const fresh = await tx.orders.findUnique({ where: { id: order.id }, select: { confirmed: true, metadata: true } });
    if (!fresh || fresh.confirmed) return null;
    const metadata = readMetadata(fresh.metadata);
    const releaseId = typeof metadata.releaseId === "string" ? metadata.releaseId : "";
    const trackId = typeof metadata.trackId === "string" ? metadata.trackId : "";
    const file = readVideoShotUpload(metadata.file);
    const outcome = file && releaseId && trackId
      ? await attachVideoShot(tx, { userId: order.userId, releaseId, trackId, file })
      : ("no_track" as const);
    const surplus = outcome === "occupied" || outcome === "no_track";
    await tx.orders.update({
      where: { id: order.id },
      data: {
        confirmed: true,
        ...(surplus
          ? {
              metadata: {
                ...metadata,
                [ORDER_SURPLUS_KEY]: { coveredBy: "no_supplement_due", detectedAt: new Date().toISOString() }
              } as Prisma.InputJsonValue
            }
          : {})
      }
    });
    return { outcome, surplus, releaseId, trackId, metadata };
  });
  await setOrderPaymentStatus({ prisma, orderId: order.id, status: "completed", completedAt: new Date() });
  if (!applied) return;
  if (applied.surplus) {
    const release = await prisma.release.findUnique({ where: { id: applied.releaseId }, select: { title: true } }).catch(() => null);
    await notifyAdminsSurplusReleasePayment(prisma, {
      orderId: order.id,
      releaseId: applied.releaseId,
      releaseTitle: release?.title?.trim() || "Без названия",
      amountRub: readExpectedAmountRub(applied.metadata),
      providerPaymentId: readProviderPaymentId(applied.metadata),
      coveredBy: "no_supplement_due"
    });
    return;
  }
  await notifyVideoShotWaiting(prisma, { releaseId: applied.releaseId, trackId: applied.trackId });
  await recordReferralPaymentSafely(prisma, order);
}

async function applyConfirmedOrder(params: {
  prisma: PrismaClient;
  order: {
    id: string;
    userId: string;
    type: OrderType;
    confirmed: boolean;
    metadata: unknown;
  };
}): Promise<void> {
  const metadata = readMetadata(params.order.metadata);
  const purpose = typeof metadata.purpose === "string" ? metadata.purpose.trim() : "";

  if (purpose === "ai_tokens") {
    const orderPaymentStatus = await getOrderPaymentStatus(params.prisma, params.order.id);
    if (orderPaymentStatus === "completed" || orderPaymentStatus === "preparing") {
      if (!params.order.confirmed) {
        await params.prisma.orders.update({
          where: { id: params.order.id },
          data: { confirmed: true }
        });
      }
      return;
    }

    const packageCode = typeof metadata.packageCode === "string" ? metadata.packageCode.trim() : "";
    const providerPaymentId =
      typeof metadata.providerPaymentId === "string" ? metadata.providerPaymentId.trim() : "";
    if (!packageCode) {
      throw new Error("AI token package code is missing");
    }

    const aiStudioStatus = await getAiStudioSystemStatus(params.prisma);
    if (aiStudioStatus === "preparing") {
      const queued = await params.prisma.$transaction(async (tx) => {
        const claimed = await transitionOrderPaymentStatus({
          prisma: tx,
          orderId: params.order.id,
          fromStatus: "pending_payment",
          toStatus: "preparing",
          completedAt: null
        });
        if (!claimed) {
          return { ok: true as const, skipped: true };
        }

        const pendingResult = await queueAiTokensForPaidPackage({
          prisma: tx,
          userId: params.order.userId,
          packageCode
        });
        if (!pendingResult.ok) {
          throw new Error(pendingResult.error);
        }

        await tx.orders.update({
          where: { id: params.order.id },
          data: { confirmed: true }
        });

        return { ok: true as const, skipped: false };
      });

      if (queued.skipped) {
        return;
      }

      const summary = readAiTokenPaymentSummary(params.order.metadata);
      const user = await readOrderUserProfile(params.prisma, params.order.userId);
      if (summary?.totalTokens) {
        await notifyAdminAboutWaitingTokens({
          prisma: params.prisma,
          artistName: user?.name ?? user?.email,
          orderTitle: `Пакет ${summary.packageName}`,
          tokens: summary.totalTokens
        });
        try {
          await sendAiTokensPendingEmail({
            to: user?.email,
            userName: user?.name,
            packageName: summary.packageName,
            totalTokens: summary.totalTokens
          });
        } catch (error) {
          console.error("[ai-token-email] pending package notification failed", {
            orderId: params.order.id,
            error
          });
        }
      }
      return;
    }

    const result = await grantAiTokensForPaidPackage({
      prisma: params.prisma,
      userId: params.order.userId,
      packageCode,
      providerPaymentId: providerPaymentId || null,
      orderId: params.order.id
    });

    if (!result.ok) {
      throw new Error(result.error);
    }

    await params.prisma.orders.update({
      where: { id: params.order.id },
      data: { confirmed: true }
    });
    await setOrderPaymentStatus({
      prisma: params.prisma,
      orderId: params.order.id,
      status: "completed",
      completedAt: new Date()
    });

    const summary = readAiTokenPaymentSummary(params.order.metadata);
    const user = await readOrderUserProfile(params.prisma, params.order.userId);
    if (summary?.totalTokens) {
      try {
        await sendAiTokensCreditedEmail({
          to: user?.email,
          userName: user?.name,
          packageName: summary.packageName,
          totalTokens: summary.totalTokens
        });
      } catch (error) {
        console.error("[ai-token-email] credited package notification failed", {
          orderId: params.order.id,
          error
        });
      }
    }
    return;
  }

  if (params.order.confirmed) {
    await setOrderPaymentStatus({
      prisma: params.prisma,
      orderId: params.order.id,
      status: "completed",
      completedAt: new Date()
    });
    return;
  }

  if (params.order.type === "release" && purpose === VIDEO_SHOT_ORDER_PURPOSE) {
    await applyVideoShotOrder(params.prisma, params.order);
    return;
  }

  if (params.order.type === "release") {
    const releaseId = typeof metadata.releaseId === "string" ? metadata.releaseId : null;
    const release = releaseId
      ? await params.prisma.release.findFirst({
          where: { id: releaseId, userId: params.order.userId },
          select: {
            id: true,
            roles: true,
            confirmed: true,
            status: true,
            title: true,
            performer: true,
            track: { select: RELEASE_PRICING_TRACK_SELECT }
          }
        })
      : null;
    const outcome = classifyReleaseOrderPayment({
      release,
      orderId: params.order.id,
      isSupplement: metadata.extrasSupplement === true || metadata.extrasSupplement === "1"
    });

    if (release && outcome.kind === "surplus") {
      // The release was already covered: the money is kept on the order as a surplus to refund,
      // it does not touch the release, and the admins hear about it once.
      const flagged = await params.prisma.orders.updateMany({
        where: { id: params.order.id, confirmed: false },
        data: {
          confirmed: true,
          metadata: {
            ...metadata,
            [ORDER_SURPLUS_KEY]: { coveredBy: outcome.coveredBy, detectedAt: new Date().toISOString() }
          } as Prisma.InputJsonValue
        }
      });
      await setOrderPaymentStatus({
        prisma: params.prisma,
        orderId: params.order.id,
        status: "completed",
        completedAt: new Date()
      });
      if (flagged.count > 0) {
        await notifyAdminsSurplusReleasePayment(params.prisma, {
          orderId: params.order.id,
          releaseId: release.id,
          releaseTitle: release.title?.trim() || "Без названия",
          amountRub: readExpectedAmountRub(metadata),
          providerPaymentId: readProviderPaymentId(metadata),
          coveredBy: outcome.coveredBy
        });
      }
      return;
    }

    if (release && outcome.kind !== "already_applied") {
      // A supplement for added extras keeps the release's original payment record.
      const supplementRoles = readPendingExtrasSupplement(release.roles)
        ? withExtrasSupplementPaid(release.roles as Record<string, unknown>, { orderId: params.order.id })
        : null;
      const usageRoles = supplementRoles
        ? supplementRoles
        : (mergeReleaseRolesPaymentUsage(
            release.roles ?? null,
            buildStandalonePaymentUsage({ orderId: params.order.id })
          ) as Record<string, unknown>);
      // The extras on the tracks now are paid: a moderator removing them later does not make the
      // artist pay for them again.
      const paymentRoles = withPaidExtras(usageRoles, countReleaseExtras(release.track ?? [])) as Prisma.InputJsonValue;
      if (outcome.kind === "covers") {
        // Only the request that actually confirms the release enters it into the queue and
        // tells the admin (the webhook and the return page may apply the same payment).
        const entered = await params.prisma.release.updateMany({
          where: { id: release.id, userId: params.order.userId, confirmed: false },
          data: {
            confirmed: true,
            status: "moderating",
            // The moderators get it now, not when the artist sent it: moderation times count from here.
            roles: withReleaseTimelineStamp(markSubmittedToModeration(paymentRoles), "queuedAt") as Prisma.InputJsonValue
          }
        });
        const lifecycle = getReleaseLifecycleStatus(release.status, release.roles);
        if (entered.count > 0 && lifecycle === "moderation") {
          void notifyReleaseSubmitted({
            releaseId: release.id,
            releaseTitle: release.title?.trim() || "Без названия",
            artistName: release.performer?.trim() || "Неизвестный исполнитель",
            paid: true,
            newArtists: readReleaseDelivery((release.roles as { submissionData?: unknown } | null)?.submissionData)
              .artistCards.filter((card) => card.state === "new")
              .map((card) => card.name)
          }).catch((error) => {
            console.error("[telegram] paid release notification failed", { releaseId: release.id, error });
          });
        } else if (entered.count > 0) {
          // Paid after the artist withdrew it from moderation (or before sending): the payment is
          // kept, and the release goes to moderation once the artist sends it.
          await deliverUserNotificationSafely(params.prisma, {
            id: `release-paid-not-sent-${release.id}`,
            userId: params.order.userId,
            kind: "release_paid_not_sent",
            title: "Оплата получена",
            message: `Оплата релиза «${release.title?.trim() || "Без названия"}» получена, но он сейчас не на модерации. Откройте его и нажмите «Отправить» — платить повторно не нужно.`,
            href: `/dashboard/releases/${release.id}`,
            sourceType: "release",
            sourceId: release.id,
            sendEmail: false,
            resetReadState: true
          });
        }
      } else if (outcome.kind === "record") {
        // Already marked paid (e.g. by an admin) and possibly approved: keep its status,
        // only record which payment covered it.
        await params.prisma.release.update({
          where: { id: release.id },
          data: { roles: paymentRoles as Prisma.InputJsonValue }
        });
      }
    }
    await params.prisma.orders.update({
      where: { id: params.order.id },
      data: { confirmed: true }
    });
    await setOrderPaymentStatus({
      prisma: params.prisma,
      orderId: params.order.id,
      status: "completed",
      completedAt: new Date()
    });
    await recordReferralPaymentSafely(params.prisma, params.order);
    return;
  }

  if (params.order.type === "subscription") {
    const result = await grantSubscriptionFromConfirmedPayment({
      prisma: params.prisma,
      orderId: params.order.id,
      completedAt: new Date()
    });
    await recordReferralPaymentSafely(params.prisma, params.order);

    const summary = readSubscriptionPaymentSummary(params.order.metadata);
    const user = await readOrderUserProfile(params.prisma, params.order.userId);
    if (summary?.totalTokens && result.outcome === "queued") {
      await notifyAdminAboutWaitingTokens({
        prisma: params.prisma,
        artistName: user?.name ?? user?.email,
        orderTitle: summary.packageName,
        tokens: summary.totalTokens
      });
    }
    if (summary?.totalTokens) {
      try {
        if (result.paymentStatus === "preparing") {
          await sendAiTokensPendingEmail({
            to: user?.email,
            userName: user?.name,
            packageName: summary.packageName,
            totalTokens: summary.totalTokens
          });
        } else {
          await sendAiTokensCreditedEmail({
            to: user?.email,
            userName: user?.name,
            packageName: summary.packageName,
            totalTokens: summary.totalTokens
          });
        }
      } catch (error) {
        console.error(
          result.paymentStatus === "preparing"
            ? "[ai-token-email] pending subscription notification failed"
            : "[ai-token-email] credited subscription notification failed",
          {
            orderId: params.order.id,
            error
          }
        );
      }
    }
  }
}

type PreparingOrder = Awaited<ReturnType<typeof listPreparingAiTokenOrders>>[number];

/**
 * Credits one paid order that waited for the studio launch and marks it completed.
 * Returns the tokens credited, or null when the order was already handled or has nothing to credit.
 */
async function creditPreparingOrder(prisma: PrismaClient, order: PreparingOrder): Promise<number | null> {
  const claimed = await transitionOrderPaymentStatus({
    prisma,
    orderId: order.id,
    fromStatus: "preparing",
    toStatus: "completed",
    completedAt: new Date()
  });
  if (!claimed) {
    return null;
  }

  const metadata = readMetadata(order.metadata);
  const purpose = typeof metadata.purpose === "string" ? metadata.purpose.trim() : "";
  const providerPaymentId =
    typeof metadata.providerPaymentId === "string" ? metadata.providerPaymentId.trim() : "";
  let tokens: number | null = null;

  if (purpose === "ai_tokens") {
    const packageCode = typeof metadata.packageCode === "string" ? metadata.packageCode.trim() : "";
    if (!packageCode) {
      return null;
    }

    const result = await grantAiTokensForPaidPackage({
      prisma,
      userId: order.userId,
      packageCode,
      providerPaymentId: providerPaymentId || null,
      orderId: order.id
    });
    if (!result.ok) {
      throw new Error(result.error);
    }
    tokens = readAiTokenTotalFromOrderMetadata(order.metadata);
  } else if (order.type === "subscription") {
    const tariffId = typeof metadata.tariffId === "string" ? metadata.tariffId.trim().toLowerCase() : "standard";
    const billingPeriod = normalizeSubscriptionBillingPeriod(metadata.billingPeriod);
    const result = await grantAiTokensForSubscriptionBonus({
      prisma,
      userId: order.userId,
      tariffId,
      billingPeriod,
      providerPaymentId: providerPaymentId || null,
      orderId: order.id
    });
    if (!result.ok) {
      throw new Error(result.error);
    }
    tokens = readSubscriptionPaymentSummary(order.metadata)?.totalTokens ?? 0;
  } else {
    return null;
  }

  await prisma.orders.update({
    where: { id: order.id },
    data: { confirmed: true }
  });
  return tokens;
}

/**
 * Admin «Начислить» for one waiting order, before the studio launch. Credits exactly this order once:
 * it leaves the waiting list and the launch will not credit it again.
 */
export async function creditPreparingAiTokenOrderNow(params: {
  prisma: PrismaClient;
  orderId: string;
}): Promise<{ ok: true; tokens: number; userId: string } | { ok: false; error: string }> {
  const order = (await listPreparingAiTokenOrders(params.prisma)).find((item) => item.id === params.orderId);
  if (!order) {
    return { ok: false, error: "Заказ уже начислен или не найден." };
  }

  const tokens = await creditPreparingOrder(params.prisma, order);
  if (tokens == null) {
    return { ok: false, error: "Заказ уже начислен или его нельзя начислить." };
  }
  await decreaseAiPendingTokenBalance(params.prisma, order.userId, tokens);

  if (tokens > 0) {
    const user = await readOrderUserProfile(params.prisma, order.userId);
    try {
      await sendAiTokensCreditedEmail({
        to: user?.email,
        userName: user?.name,
        packageName: "AI Studio",
        totalTokens: tokens
      });
    } catch (error) {
      console.error("[ai-token-email] manual order credit notification failed", { orderId: order.id, error });
    }
  }
  return { ok: true, tokens, userId: order.userId };
}

export async function activateAIStudio(params: { prisma: PrismaClient }) {
  const activation = await activateAiStudioSystemStatus(params.prisma);
  const preparingOrders = await listPreparingAiTokenOrders(params.prisma);

  const creditedByUser = new Map<string, number>();

  for (const order of preparingOrders) {
    const tokens = await creditPreparingOrder(params.prisma, order);
    if (tokens == null) {
      continue;
    }
    if (tokens > 0) {
      creditedByUser.set(order.userId, (creditedByUser.get(order.userId) ?? 0) + tokens);
    }
  }

  await zeroAiPendingTokenBalances(params.prisma, [...creditedByUser.keys()]);

  for (const [userId, tokens] of creditedByUser) {
    await createAiStudioActivationNotification({
      prisma: params.prisma,
      userId,
      tokens
    });

    const user = await readOrderUserProfile(params.prisma, userId);
    try {
      await sendAiTokensCreditedEmail({
        to: user?.email,
        userName: user?.name,
        packageName: "AI Studio",
        totalTokens: tokens
      });
    } catch (error) {
      console.error("[ai-token-email] activation notification failed", {
        userId,
        error
      });
    }
  }

  return {
    alreadyActive: activation.alreadyActive,
    processedOrders: preparingOrders.length,
    affectedUsers: creditedByUser.size
  };
}

export async function updateAIStudioStatus(params: {
  prisma: PrismaClient;
  status: "preparing" | "active";
}) {
  if (params.status === "active") {
    const result = await activateAIStudio({ prisma: params.prisma });
    return {
      mode: "active" as const,
      alreadyInStatus: result.alreadyActive,
      processedOrders: result.processedOrders,
      affectedUsers: result.affectedUsers
    };
  }

  const result = await setAiStudioSystemStatus(params.prisma, "preparing");
  return {
    mode: "preparing" as const,
    alreadyInStatus: !result.changed,
    processedOrders: 0,
    affectedUsers: 0
  };
}

export async function applyYooKassaWebhookOrder(params: {
  prisma: PrismaClient;
  orderId?: string;
  providerPaymentId?: string | null;
  status: YooKassaPaymentStatus;
}): Promise<PaymentOrderResult> {
  const orderSelect = {
    id: true,
    userId: true,
    type: true,
    confirmed: true,
    metadata: true
  } as const;

  const order = params.orderId
    ? await params.prisma.orders.findUnique({
        where: { id: params.orderId },
        select: orderSelect
      })
    : (
        await params.prisma.orders.findMany({
          select: orderSelect,
          orderBy: { createdAt: "desc" },
          take: 100
        })
      ).find((item) => readMetadata(item.metadata).providerPaymentId === params.providerPaymentId) ?? null;

  if (!order) {
    return { ok: false, status: "not_found", applied: false, error: "Order not found" };
  }

  const paymentSummary = readAiTokenPaymentSummary(order.metadata) ?? readSubscriptionPaymentSummary(order.metadata);
  const orderPaymentStatus = await getOrderPaymentStatus(params.prisma, order.id);

  if (params.status !== "succeeded") {
    return {
      ok: true,
      status: params.status,
      applied: false,
      orderId: order.id,
      paymentSummary,
      aiStudioStatus: await getAiStudioSystemStatus(params.prisma)
    };
  }

  const verifiedPayment = await verifyConfirmedYooKassaPaymentForOrder({
    orderId: order.id,
    metadata: order.metadata,
    providerPaymentId: params.providerPaymentId
  });

  if (!isConfirmedYooKassaPayment(verifiedPayment)) {
    return {
      ok: true,
      status: verifiedPayment.status,
      applied: false,
      orderId: order.id,
      paymentSummary,
      aiStudioStatus: await getAiStudioSystemStatus(params.prisma)
    };
  }

  if (orderPaymentStatus === "preparing") {
    return {
      ok: true,
      status: "preparing",
      applied: false,
      orderId: order.id,
      paymentSummary,
      aiStudioStatus: "preparing"
    };
  }

  if (order.confirmed && orderPaymentStatus === "completed") {
    return {
      ok: true,
      status: "already_confirmed",
      applied: false,
      orderId: order.id,
      paymentSummary,
      aiStudioStatus: await getAiStudioSystemStatus(params.prisma)
    };
  }

  await applyConfirmedOrder({
    prisma: params.prisma,
    order: {
      ...order,
      type: order.type as OrderType
    }
  });

  const aiStudioStatus = await getAiStudioSystemStatus(params.prisma);
  const finalOrderStatus = await getOrderPaymentStatus(params.prisma, order.id);

  return {
    ok: true,
    status: finalOrderStatus === "preparing" ? "preparing" : "succeeded",
    applied: true,
    orderId: order.id,
    paymentSummary,
    aiStudioStatus
  };
}

export async function confirmYooKassaOrderAfterReturn(params: {
  prisma: PrismaClient;
  userId: string;
  orderId: string;
}): Promise<PaymentOrderResult> {
  const order = await params.prisma.orders.findFirst({
    where: {
      id: params.orderId,
      userId: params.userId
    },
    select: {
      id: true,
      userId: true,
      type: true,
      confirmed: true,
      metadata: true
    }
  });

  if (!order) {
    return { ok: false, status: "not_found", applied: false, error: "Order not found" };
  }

  const paymentSummary = readAiTokenPaymentSummary(order.metadata) ?? readSubscriptionPaymentSummary(order.metadata);
  const orderPaymentStatus = await getOrderPaymentStatus(params.prisma, order.id);

  if (orderPaymentStatus === "preparing") {
    return {
      ok: true,
      status: "preparing",
      applied: false,
      orderId: order.id,
      paymentSummary,
      aiStudioStatus: "preparing"
    };
  }

  if (order.confirmed && orderPaymentStatus === "completed") {
    return {
      ok: true,
      status: "already_confirmed",
      applied: false,
      orderId: order.id,
      paymentSummary,
      aiStudioStatus: await getAiStudioSystemStatus(params.prisma)
    };
  }

  const verifiedPayment = await verifyConfirmedYooKassaPaymentForOrder({
    orderId: order.id,
    metadata: order.metadata
  });
  if (!isConfirmedYooKassaPayment(verifiedPayment)) {
    return {
      ok: true,
      status: verifiedPayment.status,
      applied: false,
      orderId: order.id,
      paymentSummary,
      cancellationReason: verifiedPayment.cancellationReason,
      aiStudioStatus: await getAiStudioSystemStatus(params.prisma)
    };
  }

  await applyConfirmedOrder({
    prisma: params.prisma,
    order: {
      ...order,
      type: order.type as OrderType
    }
  });

  const aiStudioStatus = await getAiStudioSystemStatus(params.prisma);
  const finalOrderStatus = await getOrderPaymentStatus(params.prisma, order.id);

  return {
    ok: true,
    status: finalOrderStatus === "preparing" ? "preparing" : "succeeded",
    applied: true,
    orderId: order.id,
    paymentSummary,
    aiStudioStatus
  };
}

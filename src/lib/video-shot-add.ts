import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";

import { applyYooKassaWebhookOrder } from "@/lib/payment-order-service";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { isReleaseCopyClosed, isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";
import { OPEN_ORDER_LOOKBACK_MS, summarizeOpenReleaseOrders } from "@/lib/release-payment-guard";
import { RELEASE_PRICING_TRACK_SELECT } from "@/lib/release-pricing";
import { extrasIncludedInSubscription, getUserReleaseQuota } from "@/lib/release-quota";
import {
  attachVideoShot,
  notifyVideoShotWaiting,
  VIDEO_SHOT_ORDER_PURPOSE,
  videoShotPriceRub,
  type VideoShotUpload
} from "@/lib/video-shot-attach";
import { isOwnVideoShotUpload, readTrackVideoShotFile } from "@/lib/video-shot-shared";
import { createYooKassaPayment, getYooKassaPayment } from "@/lib/yookassa";

type Failure = { ok: false; status: number; error: string };
export type AddVideoShotResult =
  | { ok: true; kind: "added" }
  | { ok: true; kind: "payment"; confirmationUrl: string; amountRub: number }
  | Failure;

const fail = (status: number, error: string): Failure => ({ ok: false, status, error });
const ALREADY_THERE = "У этого трека уже есть видеошот. Обновите страницу.";

async function loadTarget(db: Prisma.TransactionClient | PrismaClient, params: { userId: string; releaseId: string; trackId: string }) {
  const release = await db.release.findFirst({
    where: { id: params.releaseId, userId: params.userId },
    select: {
      id: true,
      title: true,
      status: true,
      roles: true,
      track: { orderBy: { index: "asc" }, select: { id: true, title: true, ...RELEASE_PRICING_TRACK_SELECT } }
    }
  });
  const track = release?.track.find((item) => item.id === params.trackId);
  if (!release || !track) return fail(404, "Трек не найден.");
  if (
    isReleaseHiddenFromCabinet(release.roles) ||
    isReleaseCopyClosed(release.roles) ||
    getReleaseLifecycleStatus(release.status, release.roles) !== "approved"
  ) {
    return fail(409, "Отдельно видеошот добавляется только к принятому релизу.");
  }
  if (readTrackVideoShotFile(track)) return fail(409, ALREADY_THERE);
  return { ok: true as const, release, track };
}

/** The price shown in the window before the artist picks a file. */
export async function quoteVideoShot(params: {
  prisma: PrismaClient;
  userId: string;
  releaseId: string;
  trackId: string;
}): Promise<{ ok: true; amountRub: number } | Failure> {
  const target = await loadTarget(params.prisma, params);
  if (!target.ok) return target;
  const quota = await getUserReleaseQuota(params.userId, params.prisma);
  return {
    ok: true,
    amountRub: videoShotPriceRub({
      tracks: target.release.track,
      trackId: params.trackId,
      roles: target.release.roles,
      extrasIncluded: extrasIncludedInSubscription(quota)
    })
  };
}

/**
 * The artist adds a video shot to a released track. Included (PRO / ENTERPRISE) or paid before: it
 * is on the track at once. Otherwise an invoice is opened, the file waits on the order and lands on
 * the track when the payment comes. One live invoice per track: a second try reopens it.
 */
export async function addVideoShot(params: {
  prisma: PrismaClient;
  userId: string;
  email: string | null;
  releaseId: string;
  trackId: string;
  file: VideoShotUpload;
  returnUrlFor: (orderId: string) => string;
}): Promise<AddVideoShotResult> {
  const { prisma, userId, releaseId, trackId, file } = params;
  if (!isOwnVideoShotUpload(file.storageKey, userId)) return fail(400, "Загрузите видео в формате MP4 или MOV.");

  const result = await prisma.$transaction(
    async (tx): Promise<AddVideoShotResult> => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`video-shot:${trackId}`}, 0))`;
      const target = await loadTarget(tx, params);
      if (!target.ok) return target;
      const quota = await getUserReleaseQuota(userId, prisma);
      const amountRub = videoShotPriceRub({
        tracks: target.release.track,
        trackId,
        roles: target.release.roles,
        extrasIncluded: extrasIncludedInSubscription(quota)
      });

      const orders = await tx.orders.findMany({
        where: {
          userId,
          type: "release",
          confirmed: false,
          createdAt: { gte: new Date(Date.now() - OPEN_ORDER_LOOKBACK_MS) },
          AND: [
            { metadata: { path: ["purpose"], equals: VIDEO_SHOT_ORDER_PURPOSE } },
            { metadata: { path: ["trackId"], equals: trackId } }
          ]
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, createdAt: true, metadata: true }
      });
      const checked = [];
      for (const order of orders) {
        const paymentId = (order.metadata as Record<string, unknown> | null)?.providerPaymentId;
        if (typeof paymentId !== "string" || !paymentId) continue;
        try {
          checked.push({ ...order, payment: await getYooKassaPayment(paymentId) });
        } catch (error) {
          // Unknown state of an earlier payment: a second one must not start beside it.
          console.error("[video-shot] failed to check an open order", { orderId: order.id, error });
          return fail(502, "Не удалось проверить прошлый платёж. Попробуйте ещё раз через минуту.");
        }
      }
      const open = summarizeOpenReleaseOrders(checked, new Date());
      const held = checked.some((order) => order.payment.status === "waiting_for_capture");
      // Paid already, whichever file it was for: that payment covers this one, newest file wins.
      const succeeded = checked.find((order) => order.id === open.succeeded[0]);
      if (succeeded) {
        await tx.orders.update({
          where: { id: succeeded.id },
          data: { metadata: { ...(succeeded.metadata as Prisma.JsonObject), file: { ...file } } }
        });
        return { ok: true, kind: "payment", confirmationUrl: `settle:${succeeded.id}`, amountRub: 0 };
      }
      if (held) return fail(409, "Прошлый платёж ещё обрабатывается банком. Подождите пару минут.");

      if (amountRub <= 0) {
        const outcome = await attachVideoShot(tx, { userId, releaseId, trackId, file });
        return outcome === "attached" ? { ok: true, kind: "added" } : fail(409, ALREADY_THERE);
      }

      const reusable = open.reusable;
      if (reusable && reusable.amountRub === amountRub) {
        const order = checked.find((item) => item.id === reusable.orderId)!;
        await tx.orders.update({
          where: { id: order.id },
          data: { metadata: { ...(order.metadata as Prisma.JsonObject), file: { ...file } } }
        });
        return { ok: true, kind: "payment", confirmationUrl: reusable.confirmationUrl, amountRub };
      }

      const orderId = randomUUID();
      const returnUrl = params.returnUrlFor(orderId);
      let payment;
      try {
        payment = await createYooKassaPayment({
          amountRub,
          description: `Видеошот: ${target.track.title || target.release.title}`.slice(0, 128),
          returnUrl,
          customerEmail: params.email,
          idempotenceKey: orderId,
          metadata: { orderId, kind: "release", releaseId, extrasSupplement: "1", userId }
        });
      } catch (error) {
        console.error("[video-shot] failed to create payment", error);
        return fail(502, "Не удалось открыть оплату. Попробуйте ещё раз.");
      }
      if (!payment.confirmationUrl) return fail(502, "Не удалось открыть оплату. Попробуйте ещё раз.");
      await tx.orders.create({
        data: {
          id: orderId,
          userId,
          type: "release",
          confirmed: false,
          metadata: {
            purpose: VIDEO_SHOT_ORDER_PURPOSE,
            releaseId,
            trackId,
            file: { ...file },
            amountRub,
            // Not a payment for the release itself: it never frees or takes a tariff slot.
            extrasSupplement: true,
            providerPaymentId: payment.providerPaymentId,
            confirmationUrl: payment.confirmationUrl,
            returnUrl
          }
        }
      });
      return { ok: true, kind: "payment", confirmationUrl: payment.confirmationUrl, amountRub };
    },
    { maxWait: 15_000, timeout: 60_000 }
  );

  if (result.ok && result.kind === "payment" && result.confirmationUrl.startsWith("settle:")) {
    const applied = await applyYooKassaWebhookOrder({
      prisma,
      orderId: result.confirmationUrl.slice("settle:".length),
      status: "succeeded"
    });
    return applied.applied || applied.status === "already_confirmed"
      ? { ok: true, kind: "added" }
      : fail(409, "Прошлый платёж ещё обрабатывается. Подождите пару минут.");
  }
  if (result.ok && result.kind === "added") await notifyVideoShotWaiting(prisma, { releaseId, trackId });
  return result;
}

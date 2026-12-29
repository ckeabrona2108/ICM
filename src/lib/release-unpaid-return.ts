import type { Prisma, PrismaClient } from "@prisma/client";

import { isWithinReminderHours } from "@/lib/account-lifecycle-notifications";
import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import { isReleaseAwaitingPayment } from "@/lib/release-awaiting-payment";
import { getReleaseLifecycleStatus, withReleaseLifecycleState } from "@/lib/release-counts";
import { isReleaseCopyClosed, isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";
import { readPendingExtrasSupplement } from "@/lib/release-extras-supplement";
import { RELEASE_MODERATION_WITHDRAWN_KEY } from "@/lib/release-moderation-claim";
import { settleOpenReleaseOrders } from "@/lib/release-payment-guard";

/**
 * A release nobody has paid for in two weeks does not stay in «Ожидают оплаты» forever: it goes
 * back to the artist and can be sent again at any time. Nothing is deleted.
 *
 * A release never paid for becomes a draft. One whose base is already covered (an edit, a plan slot,
 * a bonus) and that waits only for extras goes back the way the artist's own withdrawal works: that
 * keeps what was paid, so sending it again does not charge the base fee.
 */
export const UNPAID_RETURN_DAYS = 14;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readTime(value: unknown): number | null {
  const time = typeof value === "string" ? new Date(value).getTime() : Number.NaN;
  return Number.isFinite(time) ? time : null;
}

/** The last time the artist sent it or started waiting; null when unknown, then it is left alone. */
function waitingSince(roles: unknown): number | null {
  const root = asRecord(roles);
  const times = [
    readTime(asRecord(root?.timeline)?.submittedAt),
    // Stamped when the contract check let it through: paying was not possible to finish before.
    readTime(asRecord(root?.timeline)?.queuedAt),
    readTime(asRecord(root?.paymentReminders)?.waitingSince),
    readTime(readPendingExtrasSupplement(root)?.requestedAt)
  ].filter((time): time is number => time !== null);
  return times.length > 0 ? Math.max(...times) : null;
}

export function isUnpaidTooLong(release: { status: string; confirmed: boolean | null; roles: unknown }, now: Date): boolean {
  if (isReleaseCopyClosed(release.roles) || isReleaseHiddenFromCabinet(release.roles)) return false;
  if (!isReleaseAwaitingPayment(release)) return false;
  const since = waitingSince(release.roles);
  return since !== null && now.getTime() - since > UNPAID_RETURN_DAYS * 86_400_000;
}

/** Back in drafts and not sent since: an old page still shows «Оплатить», but it has to be sent first. */
export function isReturnedUnpaidDraft(release: { status: string; roles: unknown }): boolean {
  return Boolean(asRecord(release.roles)?.unpaidReturnedAt) && getReleaseLifecycleStatus(release.status, release.roles) === "draft";
}

export function withUnpaidReturned(roles: unknown, now: Date): { roles: Record<string, unknown>; toDraft: boolean } {
  const toDraft = !readPendingExtrasSupplement(roles);
  const next = withReleaseLifecycleState(roles, toDraft ? "draft" : "changes_required");
  if (!toDraft) next[RELEASE_MODERATION_WITHDRAWN_KEY] = now.toISOString();
  // The next sending starts its own count of reminders.
  delete next.paymentReminders;
  next.unpaidReturnedAt = now.toISOString();
  return { roles: next, toDraft };
}

export async function returnUnpaidReleases(params: { prisma: PrismaClient; now?: Date }): Promise<{ returned: string[]; errors: Array<{ id: string; error: string }> }> {
  const { prisma } = params;
  const now = params.now ?? new Date();
  const result = { returned: [] as string[], errors: [] as Array<{ id: string; error: string }> };
  // The artist hears about it at once, so not at night.
  if (!isWithinReminderHours(now)) return result;
  const select = { id: true, userId: true, title: true, status: true, confirmed: true, roles: true } as const;
  const rows = await prisma.release.findMany({ where: { confirmed: false, status: "moderating" }, select });
  for (const row of rows) {
    if (!isUnpaidTooLong(row, now)) continue;
    try {
      const done = await prisma.$transaction(
        async (tx) => {
          // The same locks as sending and paying, in the same order.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`release-submit:${row.userId}`}, 0))`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`release-pay:${row.id}`}, 0))`;
          const open = await settleOpenReleaseOrders({ prisma, userId: row.userId, releaseId: row.id, now });
          // An invoice still open in the payer's browser: YooKassa closes it within the hour, wait for that.
          if (open.state !== "none" || open.reusable) return null;
          const current = await tx.release.findUnique({ where: { id: row.id }, select });
          if (!current || !isUnpaidTooLong(current, now)) return null;
          const next = withUnpaidReturned(current.roles, now);
          const updated = await tx.release.updateMany({
            where: { id: row.id, confirmed: false },
            data: { roles: next.roles as Prisma.InputJsonValue }
          });
          return updated.count > 0 ? next : null;
        },
        { maxWait: 15_000, timeout: 60_000 }
      );
      if (!done) continue;
      result.returned.push(row.id);
      const title = row.title?.trim() || "Без названия";
      await deliverUserNotificationSafely(prisma, {
        id: `release-unpaid-returned-${row.id}-${now.toISOString().slice(0, 10)}`,
        userId: row.userId,
        kind: "release_unpaid_returned",
        title: done.toDraft ? "Релиз вернулся в черновики" : "Изменения релиза ждут вас",
        message: done.toDraft
          ? `Релиз «${title}» не был оплачен две недели, поэтому мы вернули его в черновики. Всё сохранилось: когда будете готовы, проверьте дату выхода и отправьте его снова.`
          : `Дополнения релиза «${title}» не были оплачены две недели, поэтому мы вернули его вам. Всё сохранилось: отправьте его снова, когда будете готовы.`,
        href: done.toDraft ? "/dashboard/drafts" : "/dashboard/changes-required",
        sourceType: "release",
        sourceId: row.id,
        sendEmail: false,
        resetReadState: true
      });
    } catch (error) {
      result.errors.push({ id: row.id, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}

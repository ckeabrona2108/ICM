import { Prisma, type PrismaClient } from "@prisma/client";

import { matchStatus } from "@/lib/admin-release-queries";
import { buildShipment, clock, dayAndMonth, describeShipmentPayment, type PaymentGroup } from "@/lib/moderation-report";
import { getActiveReleaseModerationClaim } from "@/lib/release-moderation-claim";
import { readReleaseTimeline } from "@/lib/release-timeline";

/** How the report signs what admins do themselves: it is the company's work, not a moderator's. */
export const ICM_SIGNATURE = "ICM";

export interface QueuedRelease {
  id: string;
  title: string;
  artist: string | null;
  /** "27.12, 13:27"; null when not recorded. */
  sentAt: string | null;
  /** Null: nobody took it yet. */
  taken: { by: string; at: string } | null;
  group: PaymentGroup;
  payment: string;
}

type QueueRow = { id: string; title: string; performer: string | null; status: string; confirmed: boolean; upc: string | null; roles: unknown };

/**
 * The same releases as in the "На модерации" tab, with who took each to work; the latest sent first.
 * With `moderatorId`, only those this person took.
 */
export async function listModerationQueue(prisma: PrismaClient, moderatorId: string | null): Promise<QueuedRelease[]> {
  // Without the form itself (lyrics, tracks): only the payment snapshot of it is needed here.
  const rows = await prisma.$queryRaw<QueueRow[]>(Prisma.sql`
    SELECT r.id::text AS id, r.title, r.performer, r.status::text AS status, r.confirmed, r.upc,
      (r.roles::jsonb - 'submissionData') || jsonb_build_object(
        'submissionData', jsonb_build_object('paymentSnapshot', r.roles::jsonb->'submissionData'->'paymentSnapshot')
      ) AS roles
    FROM "icecream"."release" r
    WHERE r.status::text = 'moderating'
      AND jsonb_typeof(r.roles::jsonb) = 'object'
      AND COALESCE(r.roles::jsonb->>'lifecycleState', '') <> 'draft'
  `);
  const queue = rows
    .filter((row) => matchStatus(row, "moderation"))
    .map((row) => ({ row, claim: getActiveReleaseModerationClaim(row.status, row.roles), sent: readReleaseTimeline(row.roles).queuedAt }))
    .filter(({ claim }) => !moderatorId || claim?.adminId === moderatorId);

  const takenBy = [...new Set(queue.flatMap(({ claim }) => (claim ? [claim.adminId] : [])))];
  const moderators = takenBy.length
    ? await prisma.moderator_access.findMany({
        where: { user_id: { in: takenBy } },
        select: { user_id: true, user: { select: { name: true } } }
      })
    : [];
  const names = new Map(moderators.map((moderator) => [moderator.user_id, moderator.user.name]));

  return queue
    .sort((a, b) => (b.sent?.getTime() ?? 0) - (a.sent?.getTime() ?? 0))
    .map(({ row, claim, sent }) => {
      const line = buildShipment({ release: row, releaseId: row.id, merged: false });
      const payment = describeShipmentPayment(line.payment_type, line.payment_detail);
      const moment = (at: Date) => `${dayAndMonth(at)}, ${clock(at)}`;
      return {
        id: row.id,
        title: line.release_title,
        artist: line.artist_name,
        sentAt: sent ? moment(sent) : null,
        taken: claim ? { by: names.get(claim.adminId) ?? ICM_SIGNATURE, at: moment(new Date(claim.claimedAt)) } : null,
        group: payment.group,
        payment: payment.label
      };
    });
}

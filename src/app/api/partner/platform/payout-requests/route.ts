import { NextResponse } from "next/server";

import { PartnerPlatformError } from "@/lib/partner-platform";
import { requirePlatformPartner } from "@/lib/partner-platform-auth";
import { decidePayoutRequest } from "@/lib/partner-platform-payout-requests";
import { notifyPayoutDecidedSafe } from "@/lib/partner-platform-split-notify";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** { requestId, decision: "paid" | "declined", note? }: the label answers an artist's payout request. */
export async function POST(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const limited = enforceRateLimit({ key: `partner-payout-requests:${context.partner.id}`, limit: 60, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { requestId?: unknown; decision?: unknown; note?: unknown } | null;
  try {
    const decided = await decidePayoutRequest(prisma, { partnerId: context.partner.id, actorId: context.userId, requestId: body?.requestId, decision: body?.decision, note: body?.note });
    await notifyPayoutDecidedSafe(prisma, { partnerId: context.partner.id, artistUserId: decided.userId, amount: decided.amount, paid: decided.status === "paid", note: decided.note });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

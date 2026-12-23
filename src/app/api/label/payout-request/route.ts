import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getActivePartnerById } from "@/lib/partner-account";
import { getPartnerPlatformMember, PartnerPlatformError } from "@/lib/partner-platform";
import { cancelPayoutRequest, createPayoutRequest, PAYOUT_METHODS } from "@/lib/partner-platform-payout-requests";
import { notifyPayoutRequestedSafe } from "@/lib/partner-platform-split-notify";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * The label's artist asks for his money: { action: "create", method, details, comment? } takes every
 * unpaid quarter he has; { action: "cancel", requestId } takes back a request the label has not answered.
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const member = await getPartnerPlatformMember(prisma, session.user.id);
  if (!member) return NextResponse.json({ error: "Вы не артист лейбла." }, { status: 403 });
  const limited = enforceRateLimit({ key: `label-payout-request:${session.user.id}`, limit: 10, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { action?: unknown; method?: unknown; details?: unknown; comment?: unknown; requestId?: unknown } | null;
  try {
    if (body?.action === "cancel") {
      await cancelPayoutRequest(prisma, { partnerId: member.partnerId, userId: session.user.id, requestId: body.requestId });
      return NextResponse.json({ ok: true });
    }
    if (body?.action !== "create") return NextResponse.json({ error: "Неизвестное действие." }, { status: 400 });
    const partner = await getActivePartnerById(prisma, member.partnerId);
    if (!partner) return NextResponse.json({ error: "Лейбл сейчас не принимает заявки." }, { status: 400 });
    const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true, email: true } });
    const created = await createPayoutRequest(prisma, {
      partnerId: member.partnerId,
      partnerUserId: partner.userId,
      userId: session.user.id,
      name: user?.name || member.signedName || user?.email || "Артист",
      email: user?.email ?? "",
      method: body.method,
      details: body.details,
      comment: body.comment
    });
    await notifyPayoutRequestedSafe(prisma, { partnerId: member.partnerId, artistName: created.name, amount: created.amount, methodLabel: PAYOUT_METHODS[created.method] });
    return NextResponse.json({ ok: true, amount: created.amount });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

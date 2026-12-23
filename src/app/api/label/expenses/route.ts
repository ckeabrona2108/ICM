import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getPartnerPlatformMember, PartnerPlatformError } from "@/lib/partner-platform";
import { decideLabelExpense } from "@/lib/partner-platform-payouts";
import { notifyExpenseDecidedSafe } from "@/lib/partner-platform-split-notify";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** { expenseId, decision: "confirm" | "decline", reason? }: the artist answers the label about an expense on him. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const member = await getPartnerPlatformMember(prisma, session.user.id);
  if (!member) return NextResponse.json({ error: "Вы не артист лейбла." }, { status: 403 });
  const limited = enforceRateLimit({ key: `label-expenses:${session.user.id}`, limit: 30, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { expenseId?: unknown; decision?: unknown; reason?: unknown } | null;
  try {
    const expense = await decideLabelExpense(prisma, { partnerId: member.partnerId, artistUserId: session.user.id, expenseId: body?.expenseId, decision: body?.decision, reason: body?.reason });
    await notifyExpenseDecidedSafe(prisma, {
      partnerId: member.partnerId,
      artistUserId: session.user.id,
      title: expense.title,
      amount: expense.amount,
      confirmed: expense.status === "confirmed",
      reason: expense.declineReason
    });
    return NextResponse.json({ ok: true, status: expense.status });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

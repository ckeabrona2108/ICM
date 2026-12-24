import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { ArtistExpenseError, readArtistExpenses } from "@/lib/artist-expenses";
import { authOptions } from "@/lib/auth";
import { getUserContractStatus } from "@/lib/contract-verification";
import {
  createExpenseRequest,
  expenseAllowanceFor,
  expenseRequestTitle,
  listUserExpenseRequests,
  withdrawExpenseRequest
} from "@/lib/expense-requests";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { requireSecurityCode } from "@/lib/security-code-route";
import { notifyAdminExpenseRequested } from "@/lib/telegram-notifier";

export const dynamic = "force-dynamic";

/** The artist's own view: his requests and what he owes us for expenses (kinds and sums, no admin notes). */
async function view(userId: string) {
  const [requests, ledger, allowance] = await Promise.all([listUserExpenseRequests(prisma, userId), readArtistExpenses(prisma, userId), expenseAllowanceFor(prisma, userId)]);
  const waiting = ledger.pending.reduce((sum, item) => sum + item.amount, 0);
  return {
    requests,
    allowance,
    owed: Math.round((ledger.carried + waiting) * 100) / 100,
    waiting: ledger.pending.map((item) => ({ id: item.id, category: item.category, amount: item.amount, createdAt: item.createdAt }))
  };
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await view(session.user.id));
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceRateLimit({ key: `finance:expense-request:${session.user.id}`, limit: 10, windowMs: 60 * 60_000 });
  if (limited) return limited;

  // Only an artist with our signed and approved contract: the money comes back from his royalties under it.
  const contract = await getUserContractStatus({ prisma, userId: session.user.id }).catch(() => null);
  if (!contract?.isVerified || !contract.contractNumber) {
    return NextResponse.json({ error: "Заявка доступна после подписания и подтверждения лицензионного договора." }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const securityCode = await requireSecurityCode(session.user.id, "payout");
  if (!securityCode.ok) return securityCode.response;
  try {
    const created = await createExpenseRequest(prisma, {
      userId: session.user.id,
      category: body?.category,
      amount: body?.amount,
      purpose: body?.purpose,
      recipientName: body?.recipientName,
      phone: body?.phone,
      bankName: body?.bankName,
      consent: body?.consent
    });
    const state = await view(session.user.id);
    const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true, email: true } });
    void notifyAdminExpenseRequested({
      artistName: contract.signerData?.fullName || user?.name || user?.email || session.user.id,
      kind: expenseRequestTitle(created),
      amount: created.amount,
      purpose: created.purpose,
      owed: state.owed,
      recommended: await expenseAllowanceFor(prisma, session.user.id, { excludeRequestId: created.id })
        .then((allowance) => (allowance.quarters.length ? allowance.recommended : null))
        .catch(() => null)
    }).catch((error) => console.error("[expense-requests] admin ping failed", error));
    return NextResponse.json(state);
  } catch (error) {
    await securityCode.release();
    if (error instanceof ArtistExpenseError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

export async function DELETE(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const requestId = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  try {
    await withdrawExpenseRequest(prisma, { userId: session.user.id, requestId });
    return NextResponse.json(await view(session.user.id));
  } catch (error) {
    if (error instanceof ArtistExpenseError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

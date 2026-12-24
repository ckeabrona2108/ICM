import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageUsers } from "@/lib/admin-users-service";
import { ArtistExpenseError } from "@/lib/artist-expenses";
import { authOptions } from "@/lib/auth";
import { formatRubCurrency } from "@/lib/currency-format";
import {
  approveExpenseRequest,
  expenseRequestTitle,
  listExpenseRequestsForAdmin,
  rejectExpenseRequest
} from "@/lib/expense-requests";
import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

async function admin() {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!canManageUsers(session.user.role)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { adminId: session.user.id };
}

export async function GET() {
  const access = await admin();
  if ("error" in access) return access.error;
  return NextResponse.json({ requests: await listExpenseRequestsForAdmin(prisma) });
}

/** { action: "approve" | "reject", userId, requestId, reason? } — approve = we have sent the money. */
export async function POST(request: Request) {
  const access = await admin();
  if ("error" in access) return access.error;
  const body = (await request.json().catch(() => null)) as { action?: unknown; userId?: unknown; requestId?: unknown; reason?: unknown } | null;
  const userId = typeof body?.userId === "string" ? body.userId : "";
  const requestId = typeof body?.requestId === "string" ? body.requestId : "";
  try {
    if (body?.action === "approve") {
      const done = await approveExpenseRequest(prisma, { userId, requestId, adminId: access.adminId });
      await deliverUserNotificationSafely(prisma, {
        id: `expense-request-approved-${done.id}`,
        userId,
        kind: "expense_request_approved",
        title: "Заявка на расходы оплачена",
        message: `${expenseRequestTitle(done)} · ${formatRubCurrency(done.amount)} отправлены по СБП на ${done.phone}. Сумма будет удержана из ваших следующих начислений и появится в акте к отчёту.`,
        href: "/dashboard/finance",
        sendEmail: true
      });
    } else if (body?.action === "reject") {
      const done = await rejectExpenseRequest(prisma, { userId, requestId, adminId: access.adminId, reason: body.reason });
      await deliverUserNotificationSafely(prisma, {
        id: `expense-request-rejected-${done.id}`,
        userId,
        kind: "expense_request_rejected",
        title: "Заявка на расходы отклонена",
        message: `${expenseRequestTitle(done)} · ${formatRubCurrency(done.amount)}. Причина: ${done.rejectionReason}`,
        href: "/dashboard/finance",
        sendEmail: true
      });
    } else {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
    return NextResponse.json({ requests: await listExpenseRequestsForAdmin(prisma) });
  } catch (error) {
    if (error instanceof ArtistExpenseError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

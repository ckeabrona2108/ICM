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
  rejectExpenseRequest,
  resolveExpenseDispute
} from "@/lib/expense-requests";
import { readReceiptFile } from "@/lib/expense-receipt-file";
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

const dayFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "Europe/Moscow" });

/**
 * { action: "approve" | "reject" | "resolve", userId, requestId, reason?, bankShownName?, operationId?, receipt?, note? }
 * approve = we have sent the money: the receipt, the operation number and the name the bank showed are required.
 */
export async function POST(request: Request) {
  const access = await admin();
  if ("error" in access) return access.error;
  const body = (await request.json().catch(() => null)) as
    | { action?: unknown; userId?: unknown; requestId?: unknown; reason?: unknown; bankShownName?: unknown; operationId?: unknown; receipt?: { key?: unknown; name?: unknown; type?: unknown } | null; note?: unknown }
    | null;
  const userId = typeof body?.userId === "string" ? body.userId : "";
  const requestId = typeof body?.requestId === "string" ? body.requestId : "";
  try {
    if (body?.action === "approve") {
      const done = await approveExpenseRequest(prisma, {
        userId,
        requestId,
        adminId: access.adminId,
        bankShownName: body?.bankShownName,
        operationId: body?.operationId,
        receipt: body?.receipt
      });
      const payment = done.payment!;
      const deadline = dayFormat.format(new Date(done.receipt!.confirmBy));
      await deliverUserNotificationSafely(prisma, {
        id: `expense-request-approved-${done.id}`,
        userId,
        kind: "expense_request_approved",
        title: "Заявка на расходы оплачена",
        message:
          `${expenseRequestTitle(done)} · ${formatRubCurrency(done.amount)} отправлены по СБП на ${done.phone} (${done.bankName}), получатель в банке — ${payment.bankShownName}, операция № ${payment.operationId}. ` +
          `Подтвердите получение в кабинете до ${deadline}: если не ответить, перевод считается полученным. Сумма будет удержана из ваших следующих начислений и появится в акте к отчёту.`,
        href: "/dashboard/finance",
        sendEmail: true,
        emailAttachment: async () => {
          const content = await readReceiptFile(payment.receiptKey);
          const extension = payment.receiptType === "application/pdf" ? "pdf" : payment.receiptType === "image/png" ? "png" : "jpg";
          return content ? { filename: `Чек об оплате ${formatRubCurrency(done.amount)}.${extension}`, content, contentType: payment.receiptType } : null;
        },
        emailAttachmentNote: "Чек об оплате — во вложении. Он также хранится в личном кабинете, раздел «Кошелёк» → «Мои заявки»."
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
    } else if (body?.action === "resolve") {
      const done = await resolveExpenseDispute(prisma, { userId, requestId, adminId: access.adminId, note: body.note });
      await deliverUserNotificationSafely(prisma, {
        id: `expense-request-resolved-${done.id}`,
        userId,
        kind: "expense_request_approved",
        title: "Ответ по переводу",
        message: `${expenseRequestTitle(done)} · ${formatRubCurrency(done.amount)}: ${done.receipt?.note?.split("Ответ: ").pop() ?? ""}`,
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

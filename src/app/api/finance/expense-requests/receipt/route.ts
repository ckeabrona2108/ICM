import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageUsers } from "@/lib/admin-users-service";
import { authOptions } from "@/lib/auth";
import { listUserExpenseRequests } from "@/lib/expense-requests";
import { prisma } from "@/lib/prisma";
import { streamStoredObject } from "@/lib/s3";
import { safeStoredContentType } from "@/lib/stored-content-type";

export const runtime = "nodejs";

/** The receipt of a paid request: ?requestId= for the artist himself, &userId= for an admin. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = new URL(request.url);
  const asAdmin = canManageUsers(session.user.role) && Boolean(url.searchParams.get("userId"));
  const userId = asAdmin ? String(url.searchParams.get("userId")) : session.user.id;
  const requestId = url.searchParams.get("requestId") ?? "";
  const found = (await listUserExpenseRequests(prisma, userId)).find((item) => item.id === requestId);
  if (!found?.payment) return NextResponse.json({ error: "Чек не найден." }, { status: 404 });
  const stored = await streamStoredObject({ key: found.payment.receiptKey }).catch(() => null);
  if (!stored) return NextResponse.json({ error: "Чек не найден." }, { status: 404 });
  return new NextResponse(stored.body, {
    headers: {
      "Content-Type": safeStoredContentType(found.payment.receiptKey, found.payment.receiptType || stored.contentType),
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

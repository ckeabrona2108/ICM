import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageUsers } from "@/lib/admin-user-service";
import { authOptions } from "@/lib/auth";
import { creditPreparingAiTokenOrderNow } from "@/lib/payment-order-service";
import { prisma } from "@/lib/prisma";

/** Credits one paid order that waits for the AI Studio launch (exactly once). */
export async function POST(_request: Request, context: { params: { orderId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canManageUsers(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orderId = context.params.orderId?.trim();
  if (!orderId) {
    return NextResponse.json({ error: "Order id is required" }, { status: 400 });
  }

  try {
    const result = await creditPreparingAiTokenOrderNow({ prisma, orderId });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 409 });
    }
    return NextResponse.json({ success: true, tokens: result.tokens, userId: result.userId });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Не удалось начислить токены." },
      { status: 500 }
    );
  }
}

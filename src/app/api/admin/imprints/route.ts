import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-api-auth";
import { imprintHistory, updateImprint } from "@/lib/imprint";
import { adminImprintCommand, ImprintError } from "@/lib/imprint-policy";
import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

export async function GET(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const id = z.string().uuid().nullable().safeParse(new URL(request.url).searchParams.get("userId"));
  if (!id.success) return new NextResponse(null, { status: 400 });
  return NextResponse.json(await imprintHistory(id.data), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const result = adminImprintCommand.safeParse(await request.json().catch(() => null));
  if (!result.success) return NextResponse.json({ error: "Проверьте поля и укажите причину решения." }, { status: 400 });
  const command = result.data;
  try {
    const revision = await updateImprint(auth.session.user.id, command);
    if ("userId" in command) {
      await deliverUserNotificationSafely(prisma, {
        userId: command.userId, id: `imprint:${command.userId}:${revision}`, kind: "imprint_review",
        title: "Мой импринт", message: "Статус доступа или заявки изменился. Проверьте раздел «Мой импринт».",
        href: "/dashboard/profile#imprint", sendPush: false, sendEmail: false, sendTelegram: false, sendVk: false
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ImprintError) return NextResponse.json({ error: error.message }, { status: 409 });
    if (String(error).includes("23505")) return NextResponse.json({ error: "Название уже занято." }, { status: 409 });
    throw error;
  }
}

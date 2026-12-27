import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveAppBaseUrl } from "@/lib/account-security";
import { requireAdminSession } from "@/lib/admin-api-auth";
import { isAdminEmail } from "@/lib/auth";
import { inviteModerator, ModeratorInviteError, removeModerator } from "@/lib/moderator-access";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const inviteSchema = z.object({ email: z.string().trim().email().max(254), name: z.string().trim().max(120).optional() });
const removeSchema = z.object({ userId: z.string().uuid() });

/** Invites a moderator by email; the same request sends the letter again. */
export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const parsed = inviteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте адрес почты." }, { status: 400 });
  try {
    await inviteModerator(prisma, {
      email: parsed.data.email,
      name: parsed.data.name,
      invitedBy: auth.session.user.id,
      baseUrl: resolveAppBaseUrl(request),
      isAdminEmail
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ModeratorInviteError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[admin/moderators] invite failed", error);
    return NextResponse.json({ error: "Не удалось пригласить. Попробуйте ещё раз." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const parsed = removeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Модератор не найден." }, { status: 400 });
  await removeModerator(prisma, parsed.data.userId);
  return NextResponse.json({ ok: true });
}

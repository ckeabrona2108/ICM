import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { z } from "zod";

import { notifyPasswordChanged, resolveAppBaseUrl } from "@/lib/account-security";
import { authOptions } from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { requireSecurityCode } from "@/lib/security-code-route";
import { notifySecurityEvent } from "@/lib/security-codes";
import { signOutMark } from "@/lib/sign-in-revocation";

export const dynamic = "force-dynamic";

// Changing an existing password. A cabinet without one sets it through the emailed link
// (password-link), which also proves the address.
const changeSchema = z
  .object({
    currentPassword: z.string().min(1, "Введите текущий пароль"),
    newPassword: z.string().min(8, "Новый пароль — минимум 8 символов").max(128),
    confirmPassword: z.string()
  })
  .refine((value) => value.newPassword === value.confirmPassword, { message: "Пароли не совпадают" });

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const limited = enforceRateLimit({ key: `security:password:${userId}`, limit: 5, windowMs: 15 * 60_000 });
  if (limited) return limited;

  const parsed = changeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Проверьте поля" }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, name: true, password: true }
  });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (!user.password) {
    return NextResponse.json({ error: "Пароль ещё не установлен — запросите ссылку на почту" }, { status: 409 });
  }
  if (!(await verifyPassword(parsed.data.currentPassword, user.password))) {
    return NextResponse.json({ error: "Текущий пароль указан неверно" }, { status: 400 });
  }

  // The current password is checked first, so a typo does not spend a code.
  const securityCode = await requireSecurityCode(userId, "password");
  if (!securityCode.ok) return securityCode.response;

  const password = await hashPassword(parsed.data.newPassword);
  // Every other device signs in again; the one changing the password stays.
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { password }, select: { id: true } }),
    prisma.security_codes.create({ data: signOutMark(userId, session.signInId), select: { id: true } })
  ]);
  await notifyPasswordChanged({ user, kind: "changed", baseUrl: resolveAppBaseUrl(request) });
  await notifySecurityEvent(prisma, {
    userId,
    eventId: `password-changed-${Date.now()}`,
    title: "Пароль от кабинета изменён",
    message: "Пароль для входа в ICECREAMMUSIC только что сменили.",
    skip: ["email"]
  });
  // A sign-in from before sign-ins had names cannot be kept apart from the others.
  return NextResponse.json({ ok: true, signInAgain: !session.signInId });
}

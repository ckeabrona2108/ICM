import { NextResponse } from "next/server";
import { z } from "zod";

import { notifyPasswordChanged, resolveAppBaseUrl } from "@/lib/account-security";
import { activateInvitedModerator } from "@/lib/moderator-access";
import { hashPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { signOutMark } from "@/lib/sign-in-revocation";
import { enforceRateLimit, getRequestIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const resetSchema = z
  .object({
    token: z.string().trim().min(10),
    password: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128)
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: "Пароли не совпадают",
    path: ["confirmPassword"]
  });

export async function POST(request: Request) {
  const limited = enforceRateLimit({
    key: `auth:reset:${getRequestIp(request)}`,
    limit: 10,
    windowMs: 15 * 60_000
  });
  if (limited) return limited;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = resetSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Неверные данные" }, { status: 400 });
  }

  const tokenRecord = await prisma.verification_tokens.findUnique({
    where: { token: parsed.data.token },
    include: {
      user: {
        select: { id: true, email: true, name: true, password: true }
      }
    }
  });

  if (!tokenRecord || tokenRecord.type !== "recover") {
    return NextResponse.json({ error: "Ссылка для восстановления недействительна." }, { status: 400 });
  }

  if (tokenRecord.expires.getTime() < Date.now()) {
    await prisma.verification_tokens.delete({ where: { token: parsed.data.token } }).catch(() => undefined);
    return NextResponse.json({ error: "Срок действия ссылки истёк." }, { status: 400 });
  }

  const passwordHash = await hashPassword(parsed.data.password);

  await prisma.$transaction([
    prisma.user.updateMany({
      where: { id: tokenRecord.user.id },
      // The link arrived by email, so the address is proven as well.
      data: { password: passwordHash, emailVerified: new Date() }
    }),
    // Whoever was signed in with the old password is out.
    prisma.security_codes.create({ data: signOutMark(tokenRecord.user.id), select: { id: true } }),
    prisma.verification_tokens.deleteMany({
      where: {
        user_id: tokenRecord.user.id,
        type: "recover"
      }
    })
  ]);

  await activateInvitedModerator(prisma, tokenRecord.user.id);

  await notifyPasswordChanged({
    user: tokenRecord.user,
    kind: tokenRecord.user.password ? "reset" : "set",
    baseUrl: resolveAppBaseUrl(request)
  });

  return NextResponse.json({ ok: true, message: "Пароль обновлён." });
}

import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions, isAdminEmail } from "@/lib/auth";
import { linkOAuthIdentity } from "@/lib/oauth-login";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { formatHoldUntil, holdNewCodeChannel, notifySecurityEvent } from "@/lib/security-codes";
import { getTelegramAppBotConfig, verifyTelegramInitData } from "@/lib/telegram-mini-app";

export const dynamic = "force-dynamic";

const LINK_ERRORS = {
  admin: "Для этого аккаунта вход только по email и паролю.",
  taken: "Этот Telegram уже подключён к другому кабинету.",
  already_linked: "К кабинету уже подключён другой Telegram. Сначала отключите его в профиле.",
  unavailable: "Подключение Telegram временно недоступно."
} as const;

// "I already have a cabinet" in the Mini App: after signing in by email inside Telegram, the
// Telegram account from the launch data joins that cabinet. Same safety as linking in the profile.
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const limited = enforceRateLimit({ key: `linked-accounts:telegram:${userId}`, limit: 10, windowMs: 10 * 60_000 });
  if (limited) return limited;

  const config = getTelegramAppBotConfig();
  if (!config) return NextResponse.json({ error: LINK_ERRORS.unavailable }, { status: 503 });

  const body = (await request.json().catch(() => null)) as { initData?: unknown } | null;
  const check = verifyTelegramInitData(body?.initData, config.botToken);
  if (!check.ok) return NextResponse.json({ error: "Telegram не подтвердил вход. Откройте кабинет из бота ещё раз." }, { status: 400 });

  const result = await linkOAuthIdentity(
    userId,
    { provider: "telegram", providerAccountId: check.telegramUserId, email: null, name: check.name },
    { isAdminEmail }
  );
  if (!result.ok) return NextResponse.json({ error: LINK_ERRORS[result.error] }, { status: 409 });

  if (result.created) {
    const codesFrom = await holdNewCodeChannel(prisma, userId, "telegram");
    await notifySecurityEvent(prisma, {
      userId,
      eventId: `telegram-linked-${check.telegramUserId}`,
      title: "К кабинету подключён Telegram",
      message: codesFrom
        ? `Коды подтверждения начнут приходить в этот Telegram ${formatHoldUntil(codesFrom)} (МСК).`
        : "Через него можно входить в кабинет.",
      skip: ["telegram"]
    });
  }
  return NextResponse.json({ ok: true });
}

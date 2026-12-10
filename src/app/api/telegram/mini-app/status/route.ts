import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getTelegramAppBotConfig, verifyTelegramInitData } from "@/lib/telegram-mini-app";

export const dynamic = "force-dynamic";

// Before signing in, the Mini App asks whether this Telegram account already has a cabinet, so an
// artist with an email cabinet can sign in there and link Telegram instead of getting a new one.
export async function POST(request: Request) {
  const config = getTelegramAppBotConfig();
  if (!config) return NextResponse.json({ error: "unavailable" }, { status: 503 });

  const body = (await request.json().catch(() => null)) as { initData?: unknown } | null;
  const check = verifyTelegramInitData(body?.initData, config.botToken);
  if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 400 });

  const limited = enforceRateLimit({ key: `telegram-mini-app:status:${check.telegramUserId}`, limit: 30, windowMs: 10 * 60_000 });
  if (limited) return limited;

  const link = await prisma.oauth_accounts.findUnique({
    where: { provider_provider_account_id: { provider: "telegram", provider_account_id: check.telegramUserId } },
    select: { id: true }
  });
  return NextResponse.json({ linked: Boolean(link) });
}

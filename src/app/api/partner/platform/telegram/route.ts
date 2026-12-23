import { NextResponse } from "next/server";

import { PartnerPlatformError } from "@/lib/partner-platform";
import { requirePlatformPartner } from "@/lib/partner-platform-auth";
import { connectLabelBot, disconnectLabelBot } from "@/lib/partner-platform-telegram";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** { action: "connect", token } or { action: "disconnect" }: the label's own Telegram bot. */
export async function POST(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const limited = enforceRateLimit({ key: `partner-label-bot:${context.partner.id}`, limit: 10, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { action?: unknown; token?: unknown } | null;
  try {
    if (body?.action === "disconnect") {
      await disconnectLabelBot(prisma, { partnerId: context.partner.id, actorId: context.userId });
      return NextResponse.json({ ok: true });
    }
    if (body?.action !== "connect") return NextResponse.json({ error: "Неизвестное действие." }, { status: 400 });
    const bot = await connectLabelBot(prisma, { partnerId: context.partner.id, actorId: context.userId, token: body.token, brandName: context.partner.brandName });
    return NextResponse.json({ ok: true, username: bot.username });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

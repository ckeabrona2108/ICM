import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getPartnerPlatformMember, PartnerPlatformError } from "@/lib/partner-platform";
import { markChatRead, readChatThread, sendChatMessage } from "@/lib/partner-platform-chat";
import { notifyChatMessageSafe } from "@/lib/partner-platform-split-notify";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

async function member() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const found = await getPartnerPlatformMember(prisma, session.user.id);
  if (!found) return NextResponse.json({ error: "Вы не артист лейбла." }, { status: 403 });
  return { userId: session.user.id, partnerId: found.partnerId };
}

/** The artist's thread with his label; opening it reads it. */
export async function GET() {
  const context = await member();
  if (context instanceof Response) return context;
  const messages = await readChatThread(prisma, context.partnerId, context.userId);
  await markChatRead(prisma, { partnerId: context.partnerId, artistUserId: context.userId, side: "artist", actorId: context.userId });
  return NextResponse.json({ messages }, { headers: { "Cache-Control": "no-store" } });
}

/** { text }: the artist writes to his label. */
export async function POST(request: Request) {
  const context = await member();
  if (context instanceof Response) return context;
  const limited = enforceRateLimit({ key: `label-chat:${context.userId}`, limit: 40, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
  try {
    const sent = await sendChatMessage(prisma, { partnerId: context.partnerId, artistUserId: context.userId, from: "artist", actorId: context.userId, text: body?.text });
    if (sent.notify) await notifyChatMessageSafe(prisma, { partnerId: context.partnerId, artistUserId: context.userId, to: "label", text: sent.message.text });
    return NextResponse.json({ ok: true, message: sent.message });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

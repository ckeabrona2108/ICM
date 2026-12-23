import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getPartnerPlatformMember, PartnerPlatformError } from "@/lib/partner-platform";
import { createLinkCode, unlinkArtist } from "@/lib/partner-platform-telegram";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** { action: "link" } → a one-time t.me link to the label's bot; { action: "unlink" } stops the messages. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const member = await getPartnerPlatformMember(prisma, session.user.id);
  if (!member) return NextResponse.json({ error: "Вы не артист лейбла." }, { status: 403 });
  const limited = enforceRateLimit({ key: `label-bot-link:${session.user.id}`, limit: 20, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { action?: unknown } | null;
  try {
    if (body?.action === "unlink") {
      await unlinkArtist(prisma, { partnerId: member.partnerId, userId: session.user.id });
      return NextResponse.json({ ok: true });
    }
    const url = await createLinkCode(prisma, { partnerId: member.partnerId, userId: session.user.id });
    return NextResponse.json({ ok: true, url });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

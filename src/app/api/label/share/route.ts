import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getPartnerPlatformMember, PartnerPlatformError, readPartnerPlatformSettings } from "@/lib/partner-platform";
import { decideShareOffer } from "@/lib/partner-platform-payouts";
import { notifyShareDecidedSafe } from "@/lib/partner-platform-split-notify";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** { decision: "accept" | "decline" }: the artist answers the label's offer of an individual share. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const member = await getPartnerPlatformMember(prisma, session.user.id);
  if (!member) return NextResponse.json({ error: "Вы не артист лейбла." }, { status: 403 });
  const limited = enforceRateLimit({ key: `label-share:${session.user.id}`, limit: 20, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { decision?: unknown } | null;
  if (body?.decision !== "accept" && body?.decision !== "decline") return NextResponse.json({ error: "Выберите: принять или отказаться." }, { status: 400 });
  try {
    const offer = await decideShareOffer(prisma, { partnerId: member.partnerId, artistUserId: session.user.id, decision: body.decision });
    const contractShare = (await readPartnerPlatformSettings(prisma, member.partnerId)).liveContract?.terms.artistShare ?? 0;
    await notifyShareDecidedSafe(prisma, { partnerId: member.partnerId, artistUserId: session.user.id, share: offer.share, contractShare, accepted: body.decision === "accept" });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

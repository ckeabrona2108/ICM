import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getActivePartnerById, partnerHostFor } from "@/lib/partner-account";
import { getPartnerPlatformMember, PartnerPlatformError, readPartnerPlatformAccess } from "@/lib/partner-platform";
import { claimManualReleasePayment, startArtistReleasePayment } from "@/lib/partner-platform-cashier";
import { notifyPartnerPlatformManualClaimSafe } from "@/lib/partner-platform-notify";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** The artist comes back to the partner's address after paying. */
function returnBase(request: Request, slug: string): string {
  const own = new URL(request.url);
  if (process.env.NODE_ENV !== "production") return own.origin;
  const host = request.headers.get("host") ?? "";
  return host && !host.startsWith("www.") ? `https://${host}` : `https://${partnerHostFor(slug)}`;
}

/** { releaseId }: the artist pays the partner (his own cashier) for a release; { releaseId, manual: true }: "I paid by the requisites". */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const member = await getPartnerPlatformMember(prisma, session.user.id);
  if (!member) return NextResponse.json({ error: "Вы не артист лейбла." }, { status: 403 });
  const limited = enforceRateLimit({ key: `label-pay:${session.user.id}`, limit: 10, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const partner = await getActivePartnerById(prisma, member.partnerId);
  if (!partner || !(await readPartnerPlatformAccess(prisma, partner.id)).open) {
    return NextResponse.json({ error: "Лейбл временно не принимает релизы." }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { releaseId?: unknown; manual?: unknown } | null;
  const releaseId = typeof body?.releaseId === "string" && /^[0-9a-f-]{36}$/iu.test(body.releaseId) ? body.releaseId : "";
  if (!releaseId) return NextResponse.json({ error: "Релиз не найден." }, { status: 404 });
  try {
    if (body?.manual === true) {
      const claimed = await claimManualReleasePayment(prisma, { partnerId: partner.id, artistUserId: session.user.id, releaseId });
      await notifyPartnerPlatformManualClaimSafe({ partnerId: partner.id, releaseId, title: claimed.title });
      return NextResponse.json({ ok: true, claimed: true });
    }
    const result = await startArtistReleasePayment(prisma, {
      partnerId: partner.id,
      artistUserId: session.user.id,
      artistEmail: session.user.email ?? null,
      releaseId,
      returnBaseUrl: returnBase(request, partner.slug)
    });
    return NextResponse.json({ ok: true, confirmationUrl: result.confirmationUrl });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[label] payment start failed", { userId: session.user.id, releaseId, error });
    return NextResponse.json({ error: "Не удалось открыть оплату. Попробуйте ещё раз." }, { status: 502 });
  }
}

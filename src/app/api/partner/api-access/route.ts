import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { notifyPartnerApiApplied } from "@/lib/partner-api-notify";
import { applyForPartnerApi, PartnerApiError, startPartnerApiTrial } from "@/lib/partner-api-subscription";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** { project, planId, catalogSize, artistsCount, monthlyIncome, site?, contact?, distributor? }: the partner applies; { action: "trial" }: the free week. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) return NextResponse.json({ error: "Партнёрский кабинет не включён." }, { status: 403 });
  const limited = enforceRateLimit({ key: `partner-api:apply:${partner.id}`, limit: 5, windowMs: 60 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (body?.action === "trial") {
    try {
      const subscription = await startPartnerApiTrial(prisma, { partnerId: partner.id, userId: session.user.id });
      return NextResponse.json({ ok: true, trialUntil: subscription.trialUntil });
    } catch (error) {
      if (error instanceof PartnerApiError) return NextResponse.json({ error: error.message }, { status: 400 });
      throw error;
    }
  }
  try {
    const subscription = await applyForPartnerApi(prisma, {
      partnerId: partner.id,
      userId: session.user.id,
      input: {
        project: body?.project,
        planId: body?.planId,
        site: body?.site,
        contact: body?.contact,
        catalogSize: body?.catalogSize,
        artistsCount: body?.artistsCount,
        monthlyIncome: body?.monthlyIncome,
        distributor: body?.distributor,
        imprint: body?.imprint,
        imprintRights: body?.imprintRights
      }
    });
    await notifyPartnerApiApplied({
      partnerId: partner.id,
      userId: session.user.id,
      brandName: partner.brandName,
      email: session.user.email ?? null,
      project: subscription.application?.project ?? "",
      planId: subscription.application?.planId ?? null
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PartnerApiError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { completePartnerOnboarding, PartnerOnboardingError } from "@/lib/partner-onboarding";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** The partner's one-time welcome: label name + short survey, or { skipped: true }. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) return NextResponse.json({ error: "Партнёрский кабинет не включён." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    const saved = await completePartnerOnboarding(prisma, {
      partnerId: partner.id,
      userId: session.user.id,
      currentBrandName: partner.brandName,
      input: body
    });
    return NextResponse.json({ ok: true, brandName: saved.brandName });
  } catch (error) {
    if (error instanceof PartnerOnboardingError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[partner/onboarding] save failed", error);
    return NextResponse.json({ error: "Не удалось сохранить. Попробуйте ещё раз." }, { status: 500 });
  }
}

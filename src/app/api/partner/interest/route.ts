import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { isPartnerFeature, setPartnerInterest } from "@/lib/partner-interest";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** { feature: "api" | "whiteLabel", on: boolean }: the partner wants a feature that is in development. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) return NextResponse.json({ error: "Партнёрский кабинет не включён." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { feature?: unknown; on?: unknown } | null;
  if (!isPartnerFeature(body?.feature)) return NextResponse.json({ error: "Неизвестная функция." }, { status: 400 });
  const interest = await setPartnerInterest(prisma, {
    partnerId: partner.id,
    userId: session.user.id,
    feature: body.feature,
    on: body.on !== false
  });
  return NextResponse.json({ ok: true, interest });
}

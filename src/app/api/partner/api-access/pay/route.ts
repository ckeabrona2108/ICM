import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { PartnerApiError, startPartnerApiPayment } from "@/lib/partner-api-subscription";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function baseUrl(request: Request): string {
  const configured = process.env.NEXTAUTH_URL?.trim() || process.env.NEXT_PUBLIC_DOMAIN?.trim();
  return (configured || new URL(request.url).origin).replace(/\/+$/u, "");
}

/** { planId }: an approved partner pays for a plan through our YooKassa. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) return NextResponse.json({ error: "Партнёрский кабинет не включён." }, { status: 403 });
  const limited = enforceRateLimit({ key: `partner-api:pay:${partner.id}`, limit: 10, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { planId?: unknown } | null;
  try {
    const result = await startPartnerApiPayment(prisma, {
      partnerId: partner.id,
      userId: session.user.id,
      brandName: partner.brandName,
      email: session.user.email ?? null,
      planId: body?.planId,
      returnBaseUrl: baseUrl(request)
    });
    return NextResponse.json({ ok: true, confirmationUrl: result.confirmationUrl });
  } catch (error) {
    if (error instanceof PartnerApiError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[partner-api] payment start failed", { partnerId: partner.id, error });
    return NextResponse.json({ error: "Не удалось открыть оплату. Попробуйте ещё раз." }, { status: 502 });
  }
}

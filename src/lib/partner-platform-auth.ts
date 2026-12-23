import { partnerApiHasPlatform } from "@/lib/partner-api-plans";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount, type PartnerAccount } from "@/lib/partner-account";
import { readPartnerApiSubscription } from "@/lib/partner-api-subscription";
import { readPartnerPlatformAccess, type PartnerPlatformAccess } from "@/lib/partner-platform";
import { prisma } from "@/lib/prisma";

export interface PlatformPartnerContext {
  partner: PartnerAccount;
  userId: string;
  access: PartnerPlatformAccess;
  lifetime: boolean;
}

/**
 * A partner who has paid for «API и White Label» at least once. A frozen one (unpaid past the
 * grace days) still manages settings and sees everything, but cannot send releases.
 */
export async function requirePlatformPartner(): Promise<PlatformPartnerContext | Response> {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) return NextResponse.json({ error: "Партнёрский кабинет не включён." }, { status: 403 });
  const access = await readPartnerPlatformAccess(prisma, partner.id);
  if (!partnerApiHasPlatform(access.state)) {
    return NextResponse.json({ error: "Сначала оплатите доступ к API и White Label." }, { status: 403 });
  }
  const subscription = await readPartnerApiSubscription(prisma, partner.id);
  return { partner, userId: session.user.id, access, lifetime: subscription.lifetime };
}

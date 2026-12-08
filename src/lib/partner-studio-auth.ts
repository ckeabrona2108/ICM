import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount, type PartnerAccount } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";

/** The signed-in account's partner record, or the response to send when there is none. */
export async function requirePartner(): Promise<{ partner: PartnerAccount; userId: string } | { error: NextResponse }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) return { error: NextResponse.json({ error: "Запись на студию есть только в партнёрском кабинете." }, { status: 403 }) };
  return { partner, userId: session.user.id };
}

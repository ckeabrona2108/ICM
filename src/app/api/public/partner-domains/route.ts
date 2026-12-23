import { NextResponse } from "next/server";

import { listActivePartnerDomains } from "@/lib/partner-domain-connect";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Connected partner domains → slug, for the middleware (it cannot reach the database itself). */
export async function GET() {
  try {
    return NextResponse.json({ domains: await listActivePartnerDomains(prisma) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[partner-domains] list failed", error);
    return NextResponse.json({ domains: {} }, { status: 503 });
  }
}

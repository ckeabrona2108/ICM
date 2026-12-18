import { NextResponse } from "next/server";

import { normalizePartnerSlug, partnerAddressTaken, PartnerAccountError } from "@/lib/partner-account";
import { requirePartner } from "@/lib/partner-studio-auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Whether a name works as the partner's address (name.icecreammusic.net), while they type it. */
export async function GET(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const limited = enforceRateLimit({ key: "partner-address:" + auth.partner.id, limit: 60, windowMs: 60000 });
  if (limited) return limited;
  const name = new URL(request.url).searchParams.get("name") ?? "";
  try {
    const address = normalizePartnerSlug(name);
    if (address === auth.partner.slug) return NextResponse.json({ ok: true, current: true });
    if (await partnerAddressTaken(prisma, address, auth.partner.id)) {
      return NextResponse.json({ ok: false, error: "Этот адрес уже занят. Попробуйте другой." });
    }
    return NextResponse.json({ ok: true, current: false });
  } catch (error) {
    if (error instanceof PartnerAccountError) return NextResponse.json({ ok: false, error: error.message });
    throw error;
  }
}

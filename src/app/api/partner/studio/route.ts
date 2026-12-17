import { NextResponse } from "next/server";

import { requireStudioPartner } from "@/lib/partner-studio-auth";
import { listPartnerSlots, PartnerStudioError, readStudioSettings, writeStudioSettings } from "@/lib/partner-studio";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireStudioPartner();
  if ("error" in auth) return auth.error;
  const [settings, slots] = await Promise.all([
    readStudioSettings(prisma, auth.partner.id),
    listPartnerSlots(prisma, auth.partner.id)
  ]);
  return NextResponse.json({ settings, slots });
}

/** Saves the studio description (name, address, price, on/off). */
export async function PUT(request: Request) {
  const auth = await requireStudioPartner();
  if ("error" in auth) return auth.error;
  const body = await request.json().catch(() => null);
  try {
    const settings = await writeStudioSettings(prisma, { partnerId: auth.partner.id, userId: auth.userId, value: body });
    return NextResponse.json({ settings });
  } catch (error) {
    if (error instanceof PartnerStudioError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[partner/studio] save failed", error);
    return NextResponse.json({ error: "Не удалось сохранить." }, { status: 500 });
  }
}

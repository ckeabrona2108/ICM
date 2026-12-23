import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminSession } from "@/lib/admin-api-auth";
import { activatePartnerPlatformDomain, PartnerPlatformError } from "@/lib/partner-platform";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const schema = z.object({ partnerId: z.string().uuid() });

/** { partnerId }: the proxy, certificate and PARTNER_CUSTOM_DOMAINS entry are ready — the domain is on. */
export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Неверные данные." }, { status: 400 });
  try {
    await activatePartnerPlatformDomain(prisma, { partnerId: parsed.data.partnerId, adminId: auth.session.user.id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

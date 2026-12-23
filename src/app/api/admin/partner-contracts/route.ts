import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminSession } from "@/lib/admin-api-auth";
import { PartnerPlatformError, reviewPartnerPlatformContract } from "@/lib/partner-platform";
import { readPartnerApiContact } from "@/lib/partner-api-subscription";
import { sendPartnerNotification } from "@/lib/partner-notifications";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const schema = z.object({ partnerId: z.string().uuid(), version: z.string().min(1).max(80), approve: z.boolean(), note: z.string().max(1000).optional() });

/** { partnerId, version, approve, note? }: our check of a label's contract with its artists. */
export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Неверные данные." }, { status: 400 });
  try {
    await reviewPartnerPlatformContract(prisma, { ...parsed.data, adminId: auth.session.user.id, note: parsed.data.note ?? null });
    const contact = await readPartnerApiContact(prisma, parsed.data.partnerId).catch(() => null);
    if (contact) {
      await sendPartnerNotification({
        id: `${parsed.data.partnerId}:contract:${parsed.data.version}:${parsed.data.approve ? "ok" : "no"}`,
        kind: "partner_platform_release",
        userId: contact.userId,
        title: parsed.data.approve ? "Договор согласован" : "Договор нужно поправить",
        message: parsed.data.approve ? "Артисты теперь видят и подписывают новую редакцию." : parsed.data.note ?? "",
        href: "/dashboard/partner/platform?tab=settings"
      }).catch((error) => console.error("[partner-contracts] notice failed", error));
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

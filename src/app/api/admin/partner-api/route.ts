import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminSession } from "@/lib/admin-api-auth";
import { grantPartnerImprint, partnerImprintBlocked } from "@/lib/imprint";
import { validImprintName } from "@/lib/imprint-policy";
import { notifyPartnerApiDecision } from "@/lib/partner-api-notify";
import { listPartnerApiApplications, PartnerApiError, readPartnerApiContact, readPartnerApiSubscription, reviewPartnerApiApplication } from "@/lib/partner-api-subscription";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  return NextResponse.json({ items: await listPartnerApiApplications(prisma) }, { headers: { "Cache-Control": "no-store" } });
}

const patchSchema = z.object({
  partnerId: z.string().uuid(),
  decision: z.enum(["approve", "reject"]).optional(),
  rejectReason: z.string().max(500).optional(),
  adminNote: z.string().max(1000).nullable().optional(),
  /** On approval: the imprint to approve, when we correct the one the label asked for. */
  imprint: z.string().max(120).optional()
});

/** Approve / reject a pending application (the partner gets a notice and a letter), or save a note. */
export async function PATCH(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Неверные данные." }, { status: 400 });
  try {
    // Approving the application approves the label's imprint: check the name is free first.
    let imprint: string | null = null;
    let contact: Awaited<ReturnType<typeof readPartnerApiContact>> = null;
    if (parsed.data.decision === "approve") {
      contact = await readPartnerApiContact(prisma, parsed.data.partnerId);
      if (!contact) return NextResponse.json({ error: "Партнёр не найден." }, { status: 404 });
      const asked = (await readPartnerApiSubscription(prisma, parsed.data.partnerId)).application?.imprint ?? null;
      const typed = parsed.data.imprint?.normalize("NFKC").replace(/ +/gu, " ").trim() || null;
      imprint = typed ?? asked;
      if (!imprint) return NextResponse.json({ error: "Впишите импринт лейбла — без него релизы выйдут под нашим названием." }, { status: 400 });
      if (!validImprintName(imprint)) return NextResponse.json({ error: "Название импринта не подходит." }, { status: 400 });
      const blocked = await partnerImprintBlocked(prisma, contact.userId, imprint);
      if (blocked) return NextResponse.json({ error: blocked }, { status: 409 });
    }
    const { subscription, decided } = await reviewPartnerApiApplication(prisma, {
      imprint,
      partnerId: parsed.data.partnerId,
      adminId: auth.session.user.id,
      decision: parsed.data.decision,
      rejectReason: parsed.data.rejectReason,
      adminNote: parsed.data.adminNote ?? (parsed.data.adminNote === null ? "" : undefined)
    });
    if (decided === "approved" && contact && imprint) {
      const partnerId = contact.partnerId;
      await grantPartnerImprint(prisma, { userId: contact.userId, actorId: auth.session.user.id, name: imprint }).catch((error) =>
        console.error("[partner-api] imprint grant failed", { partnerId, error })
      );
    }
    if (decided && subscription.application?.reviewedAt) {
      contact ??= await readPartnerApiContact(prisma, parsed.data.partnerId);
      if (contact) {
        await notifyPartnerApiDecision({
          ...contact,
          decision: decided,
          reason: subscription.application.rejectReason,
          reviewedAt: subscription.application.reviewedAt,
          planId: subscription.application.planId
        }).catch((error) => console.error("[partner-api] decision notification failed", { partnerId: parsed.data.partnerId, error }));
      }
    }
    return NextResponse.json({ subscription });
  } catch (error) {
    if (error instanceof PartnerApiError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

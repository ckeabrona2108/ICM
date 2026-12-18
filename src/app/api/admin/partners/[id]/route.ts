import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { createAdminLog } from "@/lib/admin-log-service";
import { authOptions } from "@/lib/auth";
import { disablePartnerAccount, PartnerAccountError, updatePartnerBranding } from "@/lib/partner-account";
import { sendPartnerInviteEmail } from "@/lib/partner-invite-email";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * { action: "update", ...brand } changes the brand; { action: "disable" } switches partner mode off;
 * { action: "invite" } sends the invitation letter again.
 */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action ?? "");
  try {
    if (action === "invite") {
      const [partner] = await prisma.$queryRaw<{ slug: string; brand_name: string; email: string | null; name: string | null }[]>`
        SELECT p.slug, p.brand_name, u.email, u.name FROM icecream.partner_accounts p JOIN icecream."user" u ON u.id = p.user_id
        WHERE p.id = ${params.id}::uuid AND p.status = 'active'`;
      if (!partner) return NextResponse.json({ error: "Партнёр не найден или выключен." }, { status: 404 });
      const sent = await sendPartnerInviteEmail({ to: partner.email, name: partner.name, brandName: partner.brand_name, slug: partner.slug });
      if (!sent) return NextResponse.json({ error: "Письмо не ушло: у аккаунта нет почты или почта сайта не настроена." }, { status: 502 });
      await createAdminLog(prisma, { adminId: session.user.id, action: "partner_invite_email", targetType: "partner_account", targetId: params.id });
      return NextResponse.json({ ok: true, email: partner.email });
    }
    if (action === "disable") {
      await disablePartnerAccount(prisma, params.id, "admin");
    } else if (action === "update") {
      await updatePartnerBranding(prisma, params.id, {
        slug: body?.slug,
        brandName: body?.brandName,
        logoUrl: body?.logoUrl,
        accentColor: body?.accentColor,
        tagline: body?.tagline,
        theme: body?.theme,
        releaseCode: body?.releaseCode,
        coverUrl: body?.coverUrl,
        tier: body?.tier
      });
    } else {
      return NextResponse.json({ error: "Неизвестное действие." }, { status: 400 });
    }
    await createAdminLog(prisma, {
      adminId: session.user.id,
      action: action === "disable" ? "partner_account_disable" : "partner_account_update",
      targetType: "partner_account",
      targetId: params.id
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PartnerAccountError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[admin/partners] update failed", error);
    return NextResponse.json({ error: "Не удалось сохранить." }, { status: 500 });
  }
}

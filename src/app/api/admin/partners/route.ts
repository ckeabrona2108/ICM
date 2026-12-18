import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { createAdminLog } from "@/lib/admin-log-service";
import { authOptions } from "@/lib/auth";
import { enablePartnerAccount, getPartnerAccountByUser, listPartnerAccounts, PartnerAccountError } from "@/lib/partner-account";
import { sendPartnerInviteEmail } from "@/lib/partner-invite-email";
import { PARTNER_FEATURE_LABEL, PARTNER_FEATURES, readAllPartnerInterests } from "@/lib/partner-interest";
import { describeOnboarding, readAllPartnerOnboardings } from "@/lib/partner-onboarding";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (session.user.role !== "ADMIN") return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { session };
}

export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const [list, onboardings, interests] = await Promise.all([
    listPartnerAccounts(prisma),
    readAllPartnerOnboardings(prisma),
    readAllPartnerInterests(prisma)
  ]);
  // The answers from the partner's one-time welcome survey, as one line.
  const partners = list.map((partner) => {
    const onboarding = onboardings.get(partner.id);
    const interest = interests.get(partner.id) ?? {};
    const wants = PARTNER_FEATURES.filter((feature) => interest[feature]).map((feature) => PARTNER_FEATURE_LABEL[feature]);
    return { ...partner, survey: onboarding ? describeOnboarding(onboarding) : null, wants };
  });
  return NextResponse.json({ partners });
}

/** Turns partner mode on for an account (or back on after it was switched off). */
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const userId = String(body?.userId ?? "").trim();
  if (!userId) return NextResponse.json({ error: "Выберите аккаунт партнёра." }, { status: 400 });
  try {
    const before = await getPartnerAccountByUser(prisma, userId);
    const partner = await enablePartnerAccount(prisma, {
      userId,
      adminId: auth.session.user.id,
      input: {
        slug: body?.slug,
        brandName: body?.brandName,
        logoUrl: body?.logoUrl,
        accentColor: body?.accentColor,
        tagline: body?.tagline,
        theme: body?.theme,
        releaseCode: body?.releaseCode,
        coverUrl: body?.coverUrl,
        tier: body?.tier
      }
    });
    await createAdminLog(prisma, {
      adminId: auth.session.user.id,
      action: "partner_account_enable",
      targetType: "user",
      targetId: userId,
      payload: { partnerId: partner.id, slug: partner.slug, tier: partner.tier }
    });
    // Someone who becomes a partner (not a re-save of an active one) gets a letter with the cabinet link.
    let invited: boolean | null = null;
    if (before?.status !== "active") {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
      invited = await sendPartnerInviteEmail({ to: user?.email, name: user?.name, brandName: partner.brandName, slug: partner.slug });
    }
    return NextResponse.json({ ok: true, partner, invited });
  } catch (error) {
    if (error instanceof PartnerAccountError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[admin/partners] enable failed", error);
    return NextResponse.json({ error: "Не удалось включить партнёра. Таблица партнёров создана?" }, { status: 500 });
  }
}

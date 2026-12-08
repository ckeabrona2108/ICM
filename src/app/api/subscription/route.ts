import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { getUserReleaseQuota } from "@/lib/release-quota";
import { getSubscriptionOverview } from "@/lib/subscription-limits";

function mapPlan(plan: "STANDARD" | "PRO" | "ENTERPRISE") {
  if (plan === "PRO") return "pro" as const;
  if (plan === "ENTERPRISE") return "enterprise" as const;
  return "standard" as const;
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [subscription, releaseQuota, partner] = await Promise.all([
    getSubscriptionOverview(prisma, session.user.id),
    getUserReleaseQuota(session.user.id, prisma),
    getActivePartnerAccount(prisma, session.user.id)
  ]);
  return NextResponse.json(
    {
      has_active_subscription: subscription.hasActiveSubscription,
      current_plan: subscription.currentPlan ? mapPlan(subscription.currentPlan) : null,
      status: subscription.hasActiveSubscription ? "active" : "none",
      ends_at: subscription.endsAt,
      days_left: subscription.countdownDays,
      release_quota: releaseQuota,
      // A partner account uploads for free, with lyrics, karaoke and video included.
      // Its releases carry the partner's own code, filled in by the wizard and not editable.
      partner_account: partner
        ? { brand_name: partner.brandName, tier: partner.tier, code: partner.releaseCode }
        : null,
      features: {
        releases_limit: subscription.limits.releasesLimit,
        ai_day_limit: subscription.limits.aiDayLimit,
        ai_month_limit: subscription.limits.aiMonthLimit,
        ai_enabled: subscription.limits.aiEnabled
      },
      subscription
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

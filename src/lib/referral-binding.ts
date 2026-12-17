import { cookies, headers } from "next/headers";

import { inviteDigest, releaseCookie } from "@/lib/connect/release-token";
import { bindPartnerAttributionAfterSignUp } from "@/lib/partner-attribution";
import { prisma } from "@/lib/prisma";
import { REFERRAL_COOKIE } from "@/lib/referral-shared";
import { bindReferral } from "@/lib/referrals";

/**
 * Right after an account is created (email or VK / Yandex / Telegram sign-in): ties it to the
 * artist whose link it came from. The code comes from the sign-up form or the link cookie.
 * Never blocks sign-up.
 */
export async function bindReferralAfterSignUp(userId: string, formCode?: string | null): Promise<void> {
  await Promise.all([bindLegacyReferral(userId, formCode), bindPartnerAttributionAfterSignUp(userId), markConnectSignup(userId)]);
}

async function bindLegacyReferral(userId: string, formCode?: string | null): Promise<void> {
  try {
    let code = formCode?.trim() || null;
    if (!code) {
      try {
        code = cookies().get(REFERRAL_COOKIE)?.value ?? null;
      } catch {
        code = null;
      }
    }
    if (!code) return;
    await bindReferral(prisma, { referredId: userId, code });
  } catch (error) {
    console.error("[referrals] bind after sign-up failed", { userId, error });
  }
}

// Only a later proof from the same chat can convert this marker into attribution.
async function markConnectSignup(userId: string) {
  try {
    if (process.env.PARTNERS_V2_ENABLED !== "true" || process.env.PARTNER_ANALYTICS_ENABLED !== "true") return;
    const digest = inviteDigest(cookies().get(releaseCookie)?.value ?? "");
    if (!digest || headers().get("dnt") === "1" || headers().get("sec-gpc") === "1") return;
    await prisma.$executeRaw`INSERT INTO icecream.connect_release_claims (order_id,user_id,invite_digest,signup)
      SELECT id,${userId}::uuid,invite_digest,true FROM icecream.connect_orders
      WHERE invite_digest=${digest} AND invite_expires_at>now() AND release_user_id IS NULL
      ON CONFLICT DO NOTHING`;
  } catch {
    console.error("[partners/connect] could not mark registration");
  }
}

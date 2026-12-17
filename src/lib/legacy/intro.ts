import { prisma } from "@/lib/prisma";
import { effectiveCatalog } from "./engine";
import { levelForXp } from "./levels";
import { readOverrides, readProfile, readUnlocks } from "./store";
import { isLegacyEnabled } from "./sync";
import { OWN_LABEL } from "./unlocks";

/** Read-only onboarding summary for the authenticated user's partner account. */
export async function getPartnerLegacyIntro(partnerId: string) {
  if (!isLegacyEnabled()) return null;
  const [profile, unlocks, overrides] = await Promise.all([
    readProfile(prisma, "PARTNER", partnerId),
    readUnlocks(prisma, "PARTNER", partnerId),
    readOverrides(prisma)
  ]);
  const titles = new Map(effectiveCatalog("PARTNER", overrides)
    .filter((item) => item.active && !item.private && !item.secret)
    .map((item) => [item.id, item.title]));
  const earned = unlocks.filter((item) => !item.revokedAt && titles.has(item.achievementId))
    .sort((a, b) => b.discoveredAt.getTime() - a.discoveredAt.getTime())
    .map((item) => titles.get(item.achievementId)!);
  const xp = profile?.xpTotal ?? 0;
  const threshold = overrides.get(OWN_LABEL.achievementIds.PARTNER)?.imprintThreshold ?? OWN_LABEL.defaultThreshold;
  return { xp, level: levelForXp(xp).partnerTitle, earned, threshold };
}

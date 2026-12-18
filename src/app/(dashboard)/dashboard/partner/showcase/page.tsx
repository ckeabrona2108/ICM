import { getServerSession } from "next-auth";

import { PartnerShowcaseEditor } from "@/components/dashboard/partner-showcase-editor";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { readPartnerOnboarding } from "@/lib/partner-onboarding";
import { partnerSiteUrl } from "@/lib/partner-site";
import { prisma } from "@/lib/prisma";

export default async function PartnerShowcasePage() {
  const session = await getServerSession(authOptions);
  const partner = session?.user?.id ? await getActivePartnerAccount(prisma, session.user.id) : null;
  const setup = partner ? await readPartnerOnboarding(prisma, partner.id) : null;

  return (
    <PartnerShowcaseEditor
      mode="profile"
      accountSlug={partner?.slug}
      siteUrl={partner ? partnerSiteUrl(partner.slug) : ""}
      suggestedName={setup?.brandName || partner?.brandName}
      suggestedSpecialties={setup?.specialties}
    />
  );
}

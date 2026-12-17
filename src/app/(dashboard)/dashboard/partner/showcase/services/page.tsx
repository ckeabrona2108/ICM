import { getServerSession } from "next-auth";

import { PartnerShowcaseEditor } from "@/components/dashboard/partner-showcase-editor";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { partnerSiteUrl } from "@/lib/partner-site";
import { prisma } from "@/lib/prisma";

export default async function PartnerShowcaseServicesPage() {
  const session = await getServerSession(authOptions);
  const partner = session?.user?.id ? await getActivePartnerAccount(prisma, session.user.id) : null;
  return <PartnerShowcaseEditor mode="services" siteUrl={partner ? partnerSiteUrl(partner.slug) : ""} />;
}

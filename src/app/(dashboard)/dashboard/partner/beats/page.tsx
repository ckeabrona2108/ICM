import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import { PartnerBeats } from "@/components/dashboard/partner-beats";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { partnerSiteUrl } from "@/lib/partner-site";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function PartnerBeatsPage() {
  if (process.env.PARTNERS_V2_ENABLED !== "true") notFound();
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  return (
    <DashboardShell className="mx-auto max-w-[1160px] space-y-5">
      <PartnerBeats siteUrl={partnerSiteUrl(partner.slug)} />
    </DashboardShell>
  );
}

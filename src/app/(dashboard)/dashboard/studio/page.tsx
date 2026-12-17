import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { StudioManager } from "@/components/studio/studio-manager";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount, partnerHostFor, PARTNER_ROOT_DOMAIN } from "@/lib/partner-account";
import { readPartnerStudioAvailability } from "@/lib/partner-onboarding";
import { listPartnerSlots, readStudioSettings } from "@/lib/partner-studio";
import { prisma } from "@/lib/prisma";
import { absoluteSiteUrl, SITE_URL } from "@/lib/site-metadata";

export const dynamic = "force-dynamic";

/** The partner's studio: booking calendar, bookings and the studio card artists see. */
export default async function PartnerStudioPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");
  const guidedSetup = process.env.PARTNERS_V2_ENABLED === "true";
  if (guidedSetup && !await readPartnerStudioAvailability(prisma, partner.id)) {
    redirect("/dashboard/partner/settings#studio");
  }

  const [settings, slots] = await Promise.all([readStudioSettings(prisma, partner.id), listPartnerSlots(prisma, partner.id)]);
  const host = new URL(SITE_URL).hostname;
  const publicUrl = host === PARTNER_ROOT_DOMAIN || host.endsWith(`.${PARTNER_ROOT_DOMAIN}`)
    ? `https://${partnerHostFor(partner.slug)}/studio`
    : absoluteSiteUrl(`/studio/${partner.slug}`);

  return (
    <DashboardShell>
      <PageHeader
        title={settings.title || "Студия"}
        description="Открывайте окна в календаре, отправляйте ссылку артистам и принимайте записи."
      />
      <Suspense>
        <StudioManager
          initialSettings={settings}
          initialSlots={slots}
          publicUrl={publicUrl}
          guidedSetup={guidedSetup}
          brandName={partner.brandName}
          logoUrl={partner.logoUrl}
          accent={partner.accentColor}
          fallbackCover={partner.coverUrl}
        />
      </Suspense>
    </DashboardShell>
  );
}

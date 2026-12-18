import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import { PartnerSettings } from "@/components/dashboard/partner-settings";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { readPartnerOnboarding, readPartnerStudioAvailability } from "@/lib/partner-onboarding";
import { hasPartnerStudioWorkspace } from "@/lib/partner-studio";
import { readShowcaseCabinet } from "@/lib/partner-showcase";
import { prisma } from "@/lib/prisma";

export default async function PartnerSettingsPage() {
  if (process.env.PARTNERS_V2_ENABLED !== "true") notFound();
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  const [setup, showcase] = await Promise.all([
    readPartnerOnboarding(prisma, partner.id),
    readShowcaseCabinet(partner.id)
  ]);
  const [studioAvailable, studioConfigured] = await Promise.all([
    readPartnerStudioAvailability(prisma, partner.id, setup),
    hasPartnerStudioWorkspace(prisma, partner.id).catch(() => false)
  ]);

  return (
    <DashboardShell>
      <PageHeader
        title="Настройки партнёра"
        description="Выберите, чем вы занимаетесь и как выпускаете музыку. Настройки можно менять, когда появится новое направление."
      />
      <PartnerSettings
        brandName={partner.brandName}
        setup={setup}
        initialSpecialties={setup?.specialties.length ? setup.specialties : showcase.draft?.specialties ?? []}
        initialStudioAvailable={studioAvailable}
        studioConfigured={studioConfigured}
      />
    </DashboardShell>
  );
}

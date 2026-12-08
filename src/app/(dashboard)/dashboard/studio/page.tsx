import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { StudioManager } from "@/components/studio/studio-manager";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount, partnerHostFor } from "@/lib/partner-account";
import { listPartnerSlots, readStudioSettings } from "@/lib/partner-studio";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** The partner's studio: booking calendar, bookings and the studio card artists see. */
export default async function PartnerStudioPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  const [settings, slots] = await Promise.all([readStudioSettings(prisma, partner.id), listPartnerSlots(prisma, partner.id)]);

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
          publicUrl={`https://${partnerHostFor(partner.slug)}/studio`}
          brandName={partner.brandName}
          logoUrl={partner.logoUrl}
          accent={partner.accentColor}
          fallbackCover={partner.coverUrl}
        />
      </Suspense>
    </DashboardShell>
  );
}

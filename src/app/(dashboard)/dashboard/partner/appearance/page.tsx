import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import { PartnerAppearance } from "@/components/dashboard/partner-appearance";
import { DashboardShell, PageSection } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";

/** Logo, background and colours of the partner's cabinet, on a page of its own so it is easy to find. */
export default async function PartnerAppearancePage() {
  if (process.env.PARTNERS_V2_ENABLED !== "true") notFound();
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (!await getActivePartnerAccount(prisma, session.user.id)) redirect("/dashboard");
  return (
    <DashboardShell>
      <PageHeader title="Оформление" description="Логотип, фон и цвет вашего кабинета. Изменения сразу видны в вашем кабинете." />
      <PageSection><PartnerAppearance /></PageSection>
    </DashboardShell>
  );
}

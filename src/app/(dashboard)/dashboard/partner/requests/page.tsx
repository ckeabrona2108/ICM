import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import { PartnerRequestsInbox } from "@/components/dashboard/partner-requests-inbox";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function PartnerRequestsPage() {
  if (process.env.PARTNERS_V2_ENABLED !== "true" || process.env.PARTNER_REQUESTS_ENABLED !== "true") notFound();

  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  return (
    <DashboardShell>
      <PageHeader title="Заявки" description="Клиенты с витрины, которые подтвердили почту. Ответьте им письмом и отметьте, что решили." />
      <PartnerRequestsInbox workspaceEnabled={process.env.PARTNER_WORKSPACE_ENABLED === "true"} />
    </DashboardShell>
  );
}

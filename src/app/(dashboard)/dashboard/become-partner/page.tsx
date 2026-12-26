import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { BecomePartner } from "@/components/partner-showcase/become-partner";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata = { title: "Стать партнёром" };

export default async function BecomePartnerPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/become-partner");
  if (await getActivePartnerAccount(prisma, session.user.id).catch(() => null)) redirect("/dashboard/partner");

  return (
    <DashboardShell>
      <BecomePartner />
    </DashboardShell>
  );
}

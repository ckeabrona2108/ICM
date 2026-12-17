import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { PartnerProjectDetail } from "@/components/dashboard/partner-projects";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";
import { partnerWorkspaceEnabled } from "@/lib/partner-project-schema";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({ params, searchParams }: {
  params: { id: string };
  searchParams?: { tab?: string; inviteDelivery?: string };
}) {
  if (!partnerWorkspaceEnabled()) notFound();
  if (!z.string().uuid().safeParse(params.id).success) notFound();

  const session = await getServerSession(authOptions);
  if (!session) redirect(`/login?callbackUrl=${encodeURIComponent(`/dashboard/projects/${params.id}`)}`);

  if (!await getActivePartnerAccount(prisma, session.user.id)) redirect("/dashboard");
  return (
    <DashboardShell>
      <PartnerProjectDetail key={params.id} id={params.id} initialTab={searchParams?.tab} inviteFailed={searchParams?.inviteDelivery === "failed"} />
    </DashboardShell>
  );
}

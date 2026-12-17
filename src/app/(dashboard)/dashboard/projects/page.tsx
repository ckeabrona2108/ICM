import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { PartnerProjects } from "@/components/dashboard/partner-projects";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { partnerWorkspaceEnabled } from "@/lib/partner-project-schema";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { referrer: "no-referrer" };

export default async function ProjectListPage({ searchParams }: { searchParams?: { invite?: string; requestId?: string } }) {
  if (!partnerWorkspaceEnabled()) notFound();

  const invite = typeof searchParams?.invite === "string" && /^[A-Za-z0-9_-]{43}$/u.test(searchParams.invite) ? searchParams.invite : undefined;
  const session = await getServerSession(authOptions);
  if (!session) {
    const callback = invite ? `/dashboard/projects?invite=${invite}` : "/dashboard/projects";
    redirect(`/login?callbackUrl=${encodeURIComponent(callback)}`);
  }
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");
  const parsedRequest = z.string().uuid().safeParse(searchParams?.requestId);
  return (
    <DashboardShell>
      <PartnerProjects canCreate invite={invite} requestId={parsedRequest.success ? parsedRequest.data : undefined} />
    </DashboardShell>
  );
}

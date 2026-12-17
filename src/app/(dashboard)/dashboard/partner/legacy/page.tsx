import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import { LegacyCareerPage } from "@/components/legacy/career-page";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authOptions } from "@/lib/auth";
import { isLegacyEnabled } from "@/lib/legacy/sync";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = { title: "Карьера партнёра · ICECREAMMUSIC LEGACY", robots: { index: false, follow: false } };

export default async function PartnerCareerPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=%2Fdashboard%2Fpartner%2Flegacy");
  if (!isLegacyEnabled() && session.user.role !== "ADMIN") notFound();
  if (!await getActivePartnerAccount(prisma, session.user.id)) notFound();

  return <DashboardShell><LegacyCareerPage ownerType="PARTNER" /></DashboardShell>;
}

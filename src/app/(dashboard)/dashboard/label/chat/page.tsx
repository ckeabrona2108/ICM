import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { LabelChatClient } from "@/components/dashboard/label-chat-client";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authOptions } from "@/lib/auth";
import { getActivePartnerById } from "@/lib/partner-account";
import { getPartnerPlatformMember, readPartnerPlatformSettings } from "@/lib/partner-platform";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** The artist's chat with his label. */
export default async function LabelChatPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const member = await getPartnerPlatformMember(prisma, session.user.id);
  if (!member) redirect("/dashboard");
  const partner = await getActivePartnerById(prisma, member.partnerId);
  if (!partner) redirect("/dashboard/releases");
  const settings = await readPartnerPlatformSettings(prisma, partner.id);
  const owner = await prisma.user.findUnique({ where: { id: partner.userId }, select: { email: true } });
  return (
    <DashboardShell>
      <LabelChatClient brandName={partner.brandName} logoUrl={partner.logoUrl} accentColor={partner.accentColor} replyTo={settings.mail.replyTo ?? owner?.email ?? null} />
    </DashboardShell>
  );
}

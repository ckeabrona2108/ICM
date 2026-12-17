import { Settings2 } from "lucide-react";
import { getServerSession } from "next-auth";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ConnectSetupBanner } from "@/components/connect/connect-setup-banner";
import { ConnectInbox } from "@/components/connect/inbox";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function PartnerConnectPage({ searchParams }: { searchParams: { contactId?: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  return (
    <DashboardShell className="space-y-4">
      <PageHeader
        title="Чаты с клиентами"
        caption="Telegram и VK · Partner Connect"
        actions={
          <Link
            href="/dashboard/partner/settings#connect"
            className="flex items-center gap-2 rounded-xl border border-[var(--ux-border)] p-2.5 text-sm hover:bg-[var(--ux-surface-hover)]"
          >
            <Settings2 size={16} />
            Подключение
          </Link>
        }
      />
      <ConnectSetupBanner />
      <ConnectInbox initialId={searchParams.contactId} />
    </DashboardShell>
  );
}

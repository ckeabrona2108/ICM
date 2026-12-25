import { ArrowLeft } from "lucide-react";
import { getServerSession } from "next-auth";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CatalogTransferClient } from "@/components/catalog-transfer/catalog-transfer-client";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { getPartnerPlatformMember } from "@/lib/partner-platform";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function CatalogTransferPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  // Label-platform artists work under their label's contract: no transfer to us from their cabinet.
  if (await getPartnerPlatformMember(prisma, session.user.id).catch(() => null)) redirect("/dashboard");

  return (
    <DashboardShell>
      <PageHeader
        caption={
          <Link href="/dashboard/releases" className="inline-flex items-center gap-1.5 text-[14px] text-white/55 transition-colors duration-150 [@media(hover:hover)]:hover:text-white">
            <ArrowLeft className="h-4 w-4" /> Все релизы
          </Link>
        }
        title="Перенос каталога"
        description="Перенесите релизы от другого дистрибьютора к нам с теми же UPC и ISRC: прослушивания, плейлисты и история останутся."
      />
      <CatalogTransferClient />
    </DashboardShell>
  );
}

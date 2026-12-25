import { ArrowRightLeft } from "lucide-react";
import { getServerSession } from "next-auth";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ReleasesListShell } from "@/components/dashboard/releases-list-shell";
import { ctaClass } from "@/components/ui/cta";
import { authOptions } from "@/lib/auth";
import { getCabinetReleasesByUser } from "@/lib/cabinet-release-queries";
import { getPartnerPlatformMember } from "@/lib/partner-platform";
import { prisma } from "@/lib/prisma";

export default async function ReleasesPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");

  const [cabinetReleases, platformMember] = await Promise.all([
    getCabinetReleasesByUser(session.user.id),
    getPartnerPlatformMember(prisma, session.user.id).catch(() => null)
  ]);
  const approvedReleases = cabinetReleases.filter((release) => release.status === "approved");

  return (
    <ReleasesListShell
      title="Все релизы"
      description="Каталог принятых и опубликованных релизов"
      releases={approvedReleases}
      actions={
        // Label-platform artists work under their label's contract: no transfer to us from their cabinet.
        platformMember ? null : (
          <Link href="/dashboard/catalog-transfer" className={ctaClass("outline")}>
            <ArrowRightLeft className="h-4 w-4" />
            Перенос каталога
          </Link>
        )
      }
    />
  );
}

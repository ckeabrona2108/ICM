import { ArrowRightLeft, Plus } from "lucide-react";
import { getServerSession } from "next-auth";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ReleasesListShell } from "@/components/dashboard/releases-list-shell";
import { ctaClass } from "@/components/ui/cta";
import { authOptions } from "@/lib/auth";
import { getCabinetReleasesByUser } from "@/lib/cabinet-release-queries";
import { listUserTransfers } from "@/lib/catalog-transfer";
import { listTransferringReleases } from "@/lib/catalog-transfer-shared";
import { getPartnerPlatformMember } from "@/lib/partner-platform";
import { prisma } from "@/lib/prisma";

export default async function ReleasesPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");

  const [cabinetReleases, platformMember, transfers] = await Promise.all([
    getCabinetReleasesByUser(session.user.id),
    getPartnerPlatformMember(prisma, session.user.id).catch(() => null),
    listUserTransfers(prisma, session.user.id).catch((error) => {
      console.error("[releases] transfers failed to load", error);
      return [];
    })
  ]);
  const approvedReleases = cabinetReleases.filter((release) => release.status === "approved");

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });
  const dateOf = (release: (typeof cabinetReleases)[number]) => (release.startDate || release.releaseDate).slice(0, 10);
  const upcoming = cabinetReleases
    .filter((release) => ["approved", "distributed", "dsp_confirmed", "moderation", "pending_verification"].includes(release.status) && dateOf(release) >= today)
    .sort((a, b) => dateOf(a).localeCompare(dateOf(b)));

  return (
    <ReleasesListShell
      title="Все релизы"
      description="Каталог принятых и опубликованных релизов"
      releases={approvedReleases}
      upcoming={upcoming}
      transferring={listTransferringReleases(transfers, approvedReleases.map((release) => release.upc))}
      actions={
        // Label-platform artists work under their label's contract: no transfer to us from their cabinet.
        <>
          {platformMember ? null : (
            <Link href="/dashboard/catalog-transfer" className={ctaClass("outline", "md", "!h-11 !rounded-xl")}>
              <ArrowRightLeft className="h-4 w-4" />
              Перенос каталога
            </Link>
          )}
          <Link href="/dashboard/releases/new" className={ctaClass("primary", "md", "!h-11 !rounded-xl")}>
            <Plus className="h-4 w-4" />
            Новый релиз
          </Link>
        </>
      }
    />
  );
}

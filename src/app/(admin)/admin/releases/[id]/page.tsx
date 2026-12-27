import { notFound } from "next/navigation";

import { ReleaseGutCard } from "@/components/admin/release-gut-card";
import { AdminReleaseDetailsClient } from "@/components/admin/admin-release-details-client";
import { ShipperSelect } from "@/components/admin/moderation-report-controls";
import { getAdminReleaseDetailsById } from "@/lib/admin-release-details";
import { requireStaffPage } from "@/lib/admin-page-guard";
import { GutError, isGutTableMissing, readReleaseGuts } from "@/lib/gut/registry";
import { listShippers, readReleaseShipper } from "@/lib/moderation-report";
import { prisma } from "@/lib/prisma";

export default async function AdminReleaseDetailsPage({ params }: { params: { id: string } }) {
  const session = await requireStaffPage();
  // First: a release that has just come to moderation gets its codes here. It opens without them too.
  const guts = await readReleaseGuts(prisma, params.id).catch((error) => {
    if (!isGutTableMissing(error) && !(error instanceof GutError)) console.error("[admin/release] codes unavailable", error);
    return null;
  });
  const details = await getAdminReleaseDetailsById(params.id);

  if (!details) {
    notFound();
  }

  // The release opens without this line while the report tables are not there.
  const shipping =
    session.user.role === "ADMIN" && details.status === "approved"
      ? await Promise.all([listShippers(prisma), readReleaseShipper(prisma, details.id)]).catch((error) => {
          console.error("[admin/release] shipper unavailable", error);
          return null;
        })
      : null;

  return (
    <>
      {shipping ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-white/[0.08] bg-[#0d0f16] px-4 py-3">
          <span className="text-[14px] font-medium text-white/80">Кто отгрузил</span>
          <div className="w-60 max-w-full">
            <ShipperSelect people={shipping[0]} current={shipping[1]} releaseId={details.id} label="Кто отгрузил релиз" />
          </div>
        </div>
      ) : null}
      {guts && !details.hidden && (guts.hint || guts.tracks.some((track) => track.code) || ["moderation", "approved", "dsp_confirmed"].includes(details.status)) ? (
        <ReleaseGutCard key={guts.tracks.map((track) => track.code).join()} releaseId={details.id} guts={guts} />
      ) : null}
      <AdminReleaseDetailsClient details={details} />
    </>
  );
}

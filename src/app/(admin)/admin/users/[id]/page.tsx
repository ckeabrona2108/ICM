import { notFound } from "next/navigation";

import { AdminUserDetailClient } from "@/components/admin/admin-user-detail-client";
import {
  adminUserReleasesQuerySchema,
  getAdminUserProfileDetails,
  listUserReleasesForAdmin
} from "@/lib/admin-user-service";
import { getUserFinanceView } from "@/lib/finance-service";
import { prisma } from "@/lib/prisma";
import { listUserReports } from "@/lib/report-service";
import { getUserReleaseQuota } from "@/lib/release-quota";
import { getUserSubscription } from "@/lib/subscription-service";
import { getUserArtistProfileSettings } from "@/lib/artist-profile-service";
import { requireAdminPage } from "@/lib/admin-page-guard";

export default async function AdminUserDetailsPage({ params }: { params: { id: string } }) {
  await requireAdminPage();
  const profile = await getAdminUserProfileDetails(prisma, params.id);
  if (!profile) {
    notFound();
  }

  const releases = await listUserReleasesForAdmin(
    prisma,
    params.id,
    adminUserReleasesQuerySchema.parse({ page: 1, perPage: 20 })
  );

  const [finance, reports, subscription, artistProfiles, releaseQuota] =
    await Promise.all([
      getUserFinanceView(prisma, params.id),
      listUserReports(prisma, params.id),
      getUserSubscription(prisma, params.id),
      getUserArtistProfileSettings(prisma, params.id),
      getUserReleaseQuota(params.id, prisma)
    ]);

  return (
    <AdminUserDetailClient
      initialProfile={profile}
      initialReleases={releases}
      initialFinance={finance}
      initialReports={reports}
      initialSubscription={subscription}
      initialReleaseQuota={releaseQuota}
      initialArtistProfiles={artistProfiles?.profiles ?? []}
    />
  );
}

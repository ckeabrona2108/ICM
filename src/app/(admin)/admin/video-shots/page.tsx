import { AdminVideoShotsClient } from "@/components/admin/admin-video-shots-client";
import { requireAdminPage } from "@/lib/admin-page-guard";
import { prisma } from "@/lib/prisma";
import { listVideoShotQueue } from "@/lib/video-shot-review";

export const dynamic = "force-dynamic";

export default async function AdminVideoShotsPage() {
  await requireAdminPage();
  const items = await listVideoShotQueue(prisma);
  return <AdminVideoShotsClient initialItems={items} />;
}

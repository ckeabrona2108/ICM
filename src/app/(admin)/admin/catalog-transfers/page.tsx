import { AdminCatalogTransfersClient } from "@/components/admin/admin-catalog-transfers-client";
import { requireAdminPage } from "@/lib/admin-page-guard";
import { listTransfersForAdmin } from "@/lib/catalog-transfer";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function AdminCatalogTransfersPage() {
  await requireAdminPage();
  const requests = await listTransfersForAdmin(prisma);
  return <AdminCatalogTransfersClient initialRequests={requests} />;
}

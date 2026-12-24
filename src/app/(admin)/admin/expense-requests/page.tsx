import { AdminExpenseRequestsClient } from "@/components/admin/admin-expense-requests-client";
import { requireAdminPage } from "@/lib/admin-page-guard";
import { listExpenseRequestsForAdmin } from "@/lib/expense-requests";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function AdminExpenseRequestsPage() {
  await requireAdminPage();
  const requests = await listExpenseRequestsForAdmin(prisma);
  return <AdminExpenseRequestsClient initialRequests={requests} />;
}

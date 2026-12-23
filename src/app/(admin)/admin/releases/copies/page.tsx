import { AdminReleaseCopiesClient } from "@/components/admin/admin-release-copies-client";
import { requireAdminPage } from "@/lib/admin-page-guard";
import { prisma } from "@/lib/prisma";
import { loadReleaseCopyAudit } from "@/lib/release-copy-audit";

export const dynamic = "force-dynamic";

export default async function AdminReleaseCopiesPage() {
  await requireAdminPage();
  const issues = await loadReleaseCopyAudit(prisma);
  return <AdminReleaseCopiesClient initialIssues={issues} />;
}

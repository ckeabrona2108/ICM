import { LegacyManagement } from "@/components/legacy/admin-management";
import { requireAdminPage } from "@/lib/admin-page-guard";

export default async function LegacyManagementPage() {
  await requireAdminPage();
  return <LegacyManagement />;
}

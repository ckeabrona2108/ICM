import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { AdminSupportTicketsList } from "@/components/admin/admin-support-tickets-list";
import { listAdminSupportTicketsWithPartners } from "@/lib/support-service";
import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/admin-page-guard";

export default async function AdminSupportTicketsPage() {
  await requireAdminPage();
  const tickets = await listAdminSupportTicketsWithPartners(prisma);

  return (
    <DashboardShell>
      <PageHeader
        title="Тикеты поддержки"
        description="Все пользовательские обращения. Ответы отправляются только через админ-панель."
      />
      <AdminSupportTicketsList initialTickets={tickets} />
    </DashboardShell>
  );
}

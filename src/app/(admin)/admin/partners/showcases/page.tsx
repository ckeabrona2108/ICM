import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminPartnerShowcases } from "@/components/admin/admin-partner-showcases";
import { requireAdminPage } from "@/lib/admin-page-guard";

export default async function AdminPartnerShowcasesPage() {
  if (process.env.PARTNERS_V2_ENABLED !== "true") notFound();
  await requireAdminPage();

  return (
    <div className="space-y-6 pb-10">
      <header className="space-y-2">
        <Link href="/admin/partners" className="text-sm text-white/65 hover:text-white">
          ← Партнёры
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-[26px]">
          Проверка партнёрских витрин
        </h1>
        <p className="max-w-3xl text-sm text-white/65">
          Проверьте данные партнёра, контакты, услуги и портфолио перед публикацией.
        </p>
        {process.env.PARTNER_REQUESTS_ENABLED === "true" ? (
          <Link href="/admin/partners/request-reports" className="inline-flex text-sm text-violet-300 underline underline-offset-4">
            Жалобы на заявки
          </Link>
        ) : null}
      </header>
      <AdminPartnerShowcases />
    </div>
  );
}

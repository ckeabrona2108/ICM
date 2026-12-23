import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { AdminPartnerApi } from "@/components/admin/admin-partner-api";
import { AdminPartnerContracts, type AdminContractRow } from "@/components/admin/admin-partner-contracts";
import { AdminPartnerDomains, type AdminDomainRow } from "@/components/admin/admin-partner-domains";
import { getActivePartnerById } from "@/lib/partner-account";
import { isProxyAutomationConfigured } from "@/lib/partner-domain-connect";
import { listPartnerContractsForReview, listPartnerDomainRequests } from "@/lib/partner-platform";
import { contractSummary } from "@/lib/partner-platform-contract";
import { authOptions } from "@/lib/auth";
import { listPartnerApiApplications } from "@/lib/partner-api-subscription";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function AdminPartnerApiPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");
  const items = await listPartnerApiApplications(prisma).catch((error) => {
    console.error("[partner-api] admin list failed", error);
    return null;
  });
  const domainRequests = await listPartnerDomainRequests(prisma).catch(() => []);
  const domains: AdminDomainRow[] = [];
  for (const request of domainRequests) {
    const partner = await getActivePartnerById(prisma, request.partnerId).catch(() => null);
    if (!partner) continue;
    domains.push({
      partnerId: partner.id,
      brandName: partner.brandName,
      slug: partner.slug,
      host: request.domain.host,
      status: request.domain.status,
      requestedAt: request.domain.requestedAt,
      checkError: request.domain.checkError
    });
  }
  const contractRows: AdminContractRow[] = [];
  for (const row of await listPartnerContractsForReview(prisma).catch(() => [])) {
    const partner = await getActivePartnerById(prisma, row.partnerId).catch(() => null);
    if (!partner) continue;
    contractRows.push({
      partnerId: partner.id,
      brandName: partner.brandName,
      version: row.contract.version,
      title: row.contract.title,
      source: row.contract.source,
      text: row.contract.text,
      fileUrl: row.contract.file?.url ?? null,
      summary: contractSummary(row.contract.terms, partner.brandName),
      status: row.contract.review.status,
      note: row.contract.review.note,
      updatedAt: row.contract.updatedAt
    });
  }
  contractRows.sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending") || b.updatedAt.localeCompare(a.updatedAt));

  return (
    <div className="pb-10">
      <Link href="/admin/partners" className="text-sm text-white/60 hover:text-white">← Партнёры</Link>
      <h1 className="mt-2 text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">API и White Label: заявки и подписки</h1>
      <p className="mt-2 max-w-3xl text-[14px] text-white/65">
        Партнёр подаёт заявку в кабинете. После одобрения ему приходит письмо с тарифами, и он оплачивает доступ через нашу ЮKassa.
        Не оплатил продление — 3 дня всё работает, потом новые релизы не принимаются, каталог и отчёты остаются.
      </p>
      <div className="mt-6">
        {items ? (
          <AdminPartnerApi initial={items} />
        ) : (
          <p role="alert" className="rounded-xl border border-red-300/25 p-4 text-sm text-red-200">Не удалось загрузить заявки. Обновите страницу.</p>
        )}
      </div>
      <h2 className="mt-10 text-[18px] font-semibold text-white">Договоры лейблов с артистами</h2>
      <p className="mt-1 max-w-3xl text-[13.5px] text-white/60">
        Каждую новую редакцию читаем до того, как её увидят артисты. Пока новая на проверке, действует прошлая согласованная.
        Без согласованного договора регистрация артистов у лейбла закрыта.
      </p>
      <div className="mt-4"><AdminPartnerContracts rows={contractRows} /></div>
      <h2 className="mt-10 text-[18px] font-semibold text-white">Свои домены партнёров</h2>
      <p className="mt-1 max-w-3xl text-[13.5px] text-white/60">
        {isProxyAutomationConfigured()
          ? "Подключаются сами: партнёр добавляет CNAME, мы проверяем DNS и выпускаем сертификат через API прокси."
          : "Автоподключение выключено (нет NPM_API_URL / NPM_API_EMAIL / NPM_API_PASSWORD): после проверки DNS добавьте хост в прокси и нажмите кнопку."}
      </p>
      <div className="mt-4"><AdminPartnerDomains rows={domains} automated={isProxyAutomationConfigured()} /></div>
    </div>
  );
}

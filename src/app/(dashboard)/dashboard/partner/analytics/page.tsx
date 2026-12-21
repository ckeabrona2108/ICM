import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { PartnerCopyButton } from "@/components/dashboard/partner-copy-button";
import { PartnerAnalyticsReport } from "@/components/dashboard/partner-analytics-report";
import { DashboardShell, PageSection } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount, type PartnerAccount } from "@/lib/partner-account";
import { readPartnerAnalytics } from "@/lib/partner-analytics";
import { prisma } from "@/lib/prisma";
import { partnerSiteUrl } from "@/lib/partner-site";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const analyticsPath = "/dashboard/partner/analytics";
const periods = [
  { value: "7", label: "7 дней" },
  { value: "30", label: "30 дней" },
  { value: "90", label: "90 дней" },
  { value: "all", label: "Всё время" }
] as const;
type Period = (typeof periods)[number]["value"];

function AnalyticsFallback() {
  return (
    <PageSection className="space-y-4">
      <p role="status" className="text-sm text-white/65">Загружаем статистику</p>
      <div aria-hidden className="h-28 animate-pulse rounded-2xl bg-white/[0.05] motion-reduce:animate-none" />
    </PageSection>
  );
}

async function AnalyticsContent({ partner, period }: { partner: PartnerAccount; period: Period }) {
  const report = await readPartnerAnalytics(partner, period).catch((error: unknown) => {
    console.error("[partner/analytics] Could not load partner analytics", error);
    return null;
  });
  if (!report) {
    return (
      <PageSection className="space-y-2">
        <h2 className="text-lg font-semibold text-white">Статистика временно недоступна</h2>
        <p className="text-sm leading-6 text-white/65">Обновите страницу через несколько минут.</p>
      </PageSection>
    );
  }
  const referralUrl = report.publishedSlug ? `${partnerSiteUrl(partner.slug)}?ref=partner` : null;

  return (
    <>
      <PartnerAnalyticsReport report={report} period={period} />
      <PageSection className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="text-base font-semibold text-white">Ссылка с атрибуцией</h2>
          <p className="text-sm leading-6 text-white/60">
            {referralUrl
              ? "Делитесь этой ссылкой: регистрации в течение 30 дней после перехода засчитаются вам."
              : "Появится после публикации витрины."}
          </p>
        </div>
        {referralUrl ? (
          <div className="flex min-w-0 items-center gap-2 rounded-2xl bg-black/20 p-1.5 pl-4 sm:max-w-md">
            <a href={referralUrl} target="_blank" rel="noopener" className="min-w-0 truncate text-sm font-medium text-white/85 hover:text-white">
              {referralUrl.replace(/^https?:\/\//u, "").replace("/?", "?")}
            </a>
            <PartnerCopyButton value={referralUrl} label="Скопировать" />
          </div>
        ) : (
          <Link href="/dashboard/partner/showcase" className="ux-control-compact inline-flex items-center rounded-xl px-4 text-sm font-semibold">
            Открыть витрину
          </Link>
        )}
      </PageSection>
    </>
  );
}

export default async function PartnerAnalyticsPage({ searchParams }: { searchParams?: { period?: string | string[] } }) {
  if (process.env.PARTNERS_V2_ENABLED !== "true" || process.env.PARTNER_ANALYTICS_ENABLED !== "true") notFound();

  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  const period = periods.find(({ value }) => searchParams?.period === value)?.value ?? "30";
  return (
    <DashboardShell>
      <PageHeader title="Аналитика витрины" description="Сколько людей пришло на витрину и сколько из них стали клиентами." />
      <nav className="grid w-full grid-cols-4 gap-1 rounded-2xl bg-white/[0.05] p-1 sm:inline-flex sm:w-fit" aria-label="Период аналитики">
        {periods.map(({ value, label }) => (
          <Link
            key={value}
            href={`${analyticsPath}?period=${value}`}
            aria-current={period === value ? "page" : undefined}
            className={cn(
              "inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-2 text-sm sm:px-4 font-semibold text-white/65 transition-colors hover:text-white",
              period === value && "bg-white text-[#14121f] hover:text-[#14121f]"
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
      <Suspense key={period} fallback={<AnalyticsFallback />}>
        <AnalyticsContent partner={partner} period={period} />
      </Suspense>
    </DashboardShell>
  );
}

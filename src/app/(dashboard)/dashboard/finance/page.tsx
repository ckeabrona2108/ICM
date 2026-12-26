import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { FinancePageClient } from "@/components/finance/finance-page-client";
import { authOptions } from "@/lib/auth";
import { getUserContractStatus } from "@/lib/contract-verification";
import { getFinanceDashboardViewData } from "@/lib/finance-dashboard-server";
import { prisma } from "@/lib/prisma";
import { ReleaseCoversProvider } from "@/components/releases/release-covers";

export default async function FinancePage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");

  let data;
  try {
    data = await getFinanceDashboardViewData(session.user.id);
  } catch {
    return (
      <section className="rounded-2xl border border-white/[0.1] bg-white/[0.05] p-6 text-white/85">
        <h1 className="text-lg font-semibold">Финансовые данные временно недоступны</h1>
        <p className="mt-2 text-sm text-white/85">Баланс и история операций не показаны, чтобы не отображать неверные нулевые значения.</p>
        <a className="mt-4 inline-block rounded-lg border border-white/[0.1] px-3 py-2 text-sm font-medium" href="/dashboard/finance">Повторить</a>
      </section>
    );
  }

  const contractStatus = await getUserContractStatus({
    prisma,
    userId: session.user.id
  }).catch(() => null);

  return (
    <ReleaseCoversProvider>
      <FinancePageClient
        initialReports={data.reports}
        initialTransactions={data.transactions}
        initialAgreedBalance={data.agreedBalance}
        initialPendingPayout={data.pendingPayout}
        initialAccruals={data.accruals}
        initialAccrualSeries={data.accrualSeries}
        minimumPayoutAmount={data.minimumPayoutAmount}
        payoutWindow={data.payoutWindow}
        initialPayoutRequests={data.payoutRequests}
        contractNumber={contractStatus?.status === "approved" ? contractStatus.contractNumber : null}
        contractStatus={contractStatus}
      />
    </ReleaseCoversProvider>
  );
}

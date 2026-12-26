// @ts-nocheck
import { reconcileReportItems } from "@/lib/report-line-amounts";
import { prisma } from "@/lib/prisma";
import { artistVisibleReportComment } from "@/lib/report-comment";
import type { FinanceReportClientItem } from "@/lib/finance-client";
import { withNetReportRights } from "@/lib/finance-client";
import { withReportLineShares } from "@/lib/release-share";
import { getUserBalanceTotals } from "@/lib/finance-service";
import { expenseLineView, expensesForReport, readArtistExpenses } from "@/lib/artist-expenses";
import { listUserReports } from "@/lib/report-service";
import { getCurrentPayoutWindowState, type PayoutWindowState } from "@/lib/payout-schedule";
import { listUserPayoutRequests, type PayoutRequestSummary } from "@/lib/payout-request";

export interface FinanceTransactionView {
  id: string;
  date: string;
  type: "Royalty" | "Payout" | "Fee";
  amount: number;
  status: "Completed" | "Pending" | "Failed";
  description: string;
  releaseTitle: string | null;
  trackTitle: string | null;
  platformName: string | null;
  sourceReference: string | null;
}

export interface FinanceDashboardViewData {
  reports: FinanceReportClientItem[];
  transactions: FinanceTransactionView[];
  agreedBalance: number;
  pendingPayout: number;
  accruals: number;
  accrualSeries: Array<{ period: string; amount: number }>;
  pendingReportsCount: number;
  minimumPayoutAmount: number;
  payoutWindow: PayoutWindowState;
  payoutRequests: PayoutRequestSummary[];
}

function getRepo<T = Record<string, unknown>>(client: unknown, name: string): T | null {
  const repo = (client as Record<string, unknown>)[name];
  if (!repo || typeof repo !== "object") return null;
  return repo as T;
}

function toReportStatus(
  lifecycleState: string
): "agreed" | "ready_to_confirm" | "changes_requested" {
  if (lifecycleState === "agreed") return "agreed";
  if (lifecycleState === "changes_requested") return "changes_requested";
  return "ready_to_confirm";
}

function toTransactionType(type: string): "Royalty" | "Payout" | "Fee" {
  const normalized = String(type).toLowerCase();
  if (normalized === "royalty") return "Royalty";
  if (normalized === "payout") return "Payout";
  return "Fee";
}

function toTransactionStatus(
  status: string
): "Completed" | "Pending" | "Failed" {
  const normalized = String(status).toLowerCase();
  if (normalized === "completed") return "Completed";
  if (normalized === "failed") return "Failed";
  return "Pending";
}

function toDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function toReportDate(value: string | Date | null | undefined): string {
  const date = value instanceof Date ? value : new Date(String(value ?? ""));
  return Number.isNaN(date.getTime()) ? String(value ?? "").slice(0, 10) : toDate(date);
}

function decimalToNumber(value: unknown): number {
  return Number(value ?? 0);
}

function roundMoney(value: number): number {
  return Number(value.toFixed(2));
}

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function buildRecentMonthBuckets(months: number): Array<{
  key: string;
  period: string;
  start: Date;
}> {
  const now = new Date();
  const currentMonthUtcStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );

  return Array.from({ length: months }, (_, index) => {
    const shift = months - 1 - index;
    const start = new Date(
      Date.UTC(
        currentMonthUtcStart.getUTCFullYear(),
        currentMonthUtcStart.getUTCMonth() - shift,
        1
      )
    );
    const period = start
      .toLocaleString("ru-RU", {
        month: "short",
        year: "2-digit",
        timeZone: "UTC"
      })
      .replace(".", "");
    return { key: monthKey(start), period, start };
  });
}

export function readMinimumPayoutAmount(): number {
  const fallback = 2000;
  const fromEnv = Number(process.env.FINANCE_MIN_PAYOUT_AMOUNT ?? fallback);
  return Number.isFinite(fromEnv) && fromEnv >= 0 ? fromEnv : fallback;
}

// Imported royalties are source rows for a quarterly report, not completed payments.
// After an import is deleted the link to it is set to NULL, so the import origin is
// also recognised by the ledger description written at import time.
export function isImportedRoyaltyTransaction(transaction: {
  description?: string | null;
  royalty_transaction?: { financial_import_id?: string | null } | null;
}): boolean {
  const royalty = transaction.royalty_transaction;
  if (!royalty) return false;
  if (royalty.financial_import_id) return true;
  return String(transaction.description ?? "").startsWith("Royalty import");
}

export async function getFinanceDashboardViewData(
  userId: string
): Promise<FinanceDashboardViewData> {
  let balanceTransactionsRaw;
  const balanceTransactionsRepo = getRepo<{
    findMany: (args: unknown) => Promise<unknown[]>;
    aggregate?: (args: unknown) => Promise<{
      _sum: { amount?: number | null };
    }>;
  }>(prisma, "balance_transactions");
  const monthBuckets = buildRecentMonthBuckets(6);
  const accrualWindowStart = monthBuckets[0]?.start ?? new Date();

  const [reportsRaw, expenseLedger] = await Promise.all([listUserReports(prisma, userId, { strict: true }), readArtistExpenses(prisma, userId)]);
  const [totals, payoutWindow, payoutRequests] = await Promise.all([
    getUserBalanceTotals(prisma, userId),
    getCurrentPayoutWindowState(prisma),
    listUserPayoutRequests(prisma, userId)
  ]);

  if (!balanceTransactionsRepo) {
    throw new Error("Финансовые данные временно недоступны.");
  }
  balanceTransactionsRaw = await balanceTransactionsRepo.findMany({
          where: { user_id: userId },
          orderBy: { created_at: "desc" },
          take: 20,
          include: {
            royalty_transaction: {
              select: {
                id: true,
                net_amount: true,
                currency: true,
                platform_name: true,
                source_reference: true,
                financial_import_id: true,
                import: {
                  select: {
                    status: true
                  }
                },
                release: {
                  select: {
                    title: true,
                    upc: true
                  }
                },
                track: {
                  select: {
                    title: true
                  }
                }
              }
            }
          }
        });
  const reports: FinanceReportClientItem[] = reportsRaw.map((report) => ({
    id: report.id,
    periodStart: report.periodStart,
    periodEnd: report.periodEnd,
    amount: decimalToNumber(report.amount),
    status: toReportStatus(report.lifecycleState),
    quarter: report.quarter,
    year: report.year,
    quarterLabel: report.quarterLabel,
    adminComment: artistVisibleReportComment(report.adminComment),
    userComment: report.userComment,
    // Shares come from the source amounts, so they are worked out before those are replaced by
    // the net ones. Only reports with an exact 90 / 95 / 100% on every line get them.
    items: reconcileReportItems(withReportLineShares(report), decimalToNumber(report.amount)).map(withNetReportRights),
    platformTotals: report.platformTotals,
    withheld: (() => {
      const settlement = expensesForReport(expenseLedger, { id: report.id, amount: decimalToNumber(report.amount), agreed: report.lifecycleState === "agreed" });
      if (settlement.writtenOff <= 0) return null;
      return {
        amount: settlement.writtenOff,
        payable: settlement.payable,
        left: settlement.closing,
        lines: settlement.lines.filter((line) => line.withheld > 0).map(expenseLineView),
        owed: settlement.lines.filter((line) => line.left > 0).map(expenseLineView)
      };
    })()
  }));

  const agreedBalance = totals.agreedBalance;

  const pendingReportsCount = reports.filter(
    (report) => report.status === "ready_to_confirm"
  ).length;
  const accrualReports = reports.filter((report) => report.status !== "agreed");

  const ledgerTransactions: FinanceTransactionView[] = balanceTransactionsRaw
    .filter((transaction) => !isImportedRoyaltyTransaction(transaction))
    .map((transaction) => {
    const amount = decimalToNumber(transaction.amount);
    const royalty = transaction.royalty_transaction;
    const loweredDescription = String(transaction.description ?? "").toLowerCase();
    const type =
      royalty
        ? "Royalty"
        : transaction.direction === "DEBIT" &&
            (loweredDescription.includes("payout") ||
              loweredDescription.includes("withdraw") ||
              loweredDescription.includes("выплат"))
          ? "Payout"
          : transaction.direction === "DEBIT"
            ? "Fee"
            : "Royalty";

    const status =
      transaction.direction === "DEBIT" &&
      (loweredDescription.includes("pending") ||
        loweredDescription.includes("processing") ||
        loweredDescription.includes("ожидан"))
        ? "Pending"
        : "Completed";

    const releaseTitle = royalty?.release?.title?.trim();
    const trackTitle = royalty?.track?.title?.trim();
    const platformName = royalty?.platform_name?.trim();
    const sourceReference = royalty?.source_reference?.trim();
    const trackLabel = trackTitle
      ? releaseTitle && releaseTitle !== trackTitle
        ? `${releaseTitle} / ${trackTitle}`
        : trackTitle
      : releaseTitle;
    const descriptionParts = [
      trackLabel,
      platformName,
      sourceReference && !String(sourceReference).startsWith("Royalty import") ? sourceReference : null
    ].filter(Boolean);

    return {
      id: transaction.id,
      date: toDate(transaction.created_at),
      type,
      amount,
      status,
      releaseTitle,
      trackTitle,
      platformName,
      sourceReference: sourceReference ?? null,
      description:
        descriptionParts.length > 0
          ? descriptionParts.join(" • ")
          : transaction.description ?? ""
    };
    });

  // A quarterly report is the artist-facing accrual: once agreed it shows up in wallet
  // history as one line, instead of the hidden per-row royalties it was built from.
  const reportAccruals: FinanceTransactionView[] = reportsRaw
    .filter((report) => report.lifecycleState === "agreed")
    .map((report) => ({
      id: `report-${report.id}`,
      date: toReportDate(report.agreedAt ?? report.periodEnd),
      type: "Royalty" as const,
      amount: decimalToNumber(report.amount),
      status: "Completed" as const,
      description: `Отчёт за ${report.quarterLabel}`,
      releaseTitle: null,
      trackTitle: null,
      platformName: null,
      sourceReference: null
    }));
  // Settled money movements kept in the `transaction` ledger: payouts sent, admin debits and
  // refunds. They change the balance, so the artist sees them in the history too.
  const settlementRows = await prisma.transaction.findMany({
    where: { userId, status: "COMPLETED", type: { in: ["PAYOUT", "FEE", "REFUND"] } },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, type: true, amount: true, description: true, createdAt: true, processedAt: true }
  });
  const settlementTransactions: FinanceTransactionView[] = settlementRows.map((row) => {
    const type = row.type === "PAYOUT" ? "Payout" : row.type === "FEE" ? "Fee" : "Royalty";
    const comment = String(row.description ?? "").trim();
    return {
      id: `tx-${row.id}`,
      date: toDate(row.processedAt ?? row.createdAt),
      type,
      amount: type === "Royalty" ? Math.abs(decimalToNumber(row.amount)) : -Math.abs(decimalToNumber(row.amount)),
      status: "Completed" as const,
      description: type === "Payout"
        ? "Выплата по заявке"
        : type === "Fee"
          ? (comment ? `Списание: ${comment}` : "Списание с баланса")
          : (comment ? `Возврат: ${comment}` : "Возврат на баланс"),
      releaseTitle: null,
      trackTitle: null,
      platformName: null,
      sourceReference: null
    };
  });
  const transactions = [...ledgerTransactions, ...reportAccruals, ...settlementTransactions].sort((left, right) =>
    String(right.date).localeCompare(String(left.date))
  );

  const accruals = roundMoney(
    accrualReports.reduce((sum, report) => sum + decimalToNumber(report.amount), 0)
  );

  // The chart shows every report that brings money (agreed or awaiting agreement);
  // only reports sent back for rework are left out.
  const chartReports = reports.filter((report) => report.status !== "changes_requested");
  const accrualByMonth = new Map<string, number>();
  for (const report of chartReports) {
    const date = new Date(report.periodEnd || report.periodStart);
    if (Number.isNaN(date.getTime()) || date < accrualWindowStart) {
      continue;
    }
    const key = monthKey(date);
    const value = Math.max(0, decimalToNumber(report.amount));
    accrualByMonth.set(key, roundMoney((accrualByMonth.get(key) ?? 0) + value));
  }

  const accrualSeries = monthBuckets.map((bucket) => ({
    period: bucket.period,
    amount: roundMoney(accrualByMonth.get(bucket.key) ?? 0)
  }));

  return {
    reports,
    transactions,
    agreedBalance,
    pendingPayout: totals.pendingPayout,
    accruals,
    accrualSeries,
    pendingReportsCount,
    minimumPayoutAmount: readMinimumPayoutAmount(),
    payoutWindow,
    payoutRequests
  };
}

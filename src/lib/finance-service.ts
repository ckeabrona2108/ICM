/* eslint-disable @typescript-eslint/ban-ts-comment, @typescript-eslint/no-explicit-any */
// @ts-nocheck
import {
  Prisma,
  type PrismaClient
} from "@prisma/client";
import { randomUUID } from "node:crypto";

import { createAdminLog } from "@/lib/admin-log-service";
import { readArtistExpenses } from "@/lib/artist-expenses";
import {
  isAnyPrismaTableMissingError,
  isPrismaColumnMissingError,
  isPrismaTableMissingError
} from "@/lib/prisma-errors";
import { listUserReports, type UserReportItem } from "@/lib/report-service";

function toNumber(value: Prisma.Decimal | number | null | undefined): number {
  return Number(value ?? 0);
}

function monthRange(now = new Date()): { start: Date; end: Date } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999)
  );
  return { start, end };
}

export interface UserFinanceView {
  agreedBalance: number;
  pendingBalance: number;
  pendingPayout: number;
  agreedReportsBalance: number;
  settlementDelta: number;
  availableToWithdraw: number;
  reportsCount: number;
  transactions: Array<{
    id: string;
    type: TransactionType | "REPORT";
    status: TransactionStatus | "PENDING";
    amount: number;
    description: string | null;
    createdAt: string;
    processedAt: string | null;
    reportLifecycleState?: UserReportItem["lifecycleState"];
  }>;
}

type SettlementTransactionEntry = {
  type: string;
  amount: Prisma.Decimal | number;
};

const REPORT_STATUS_AGREED = "AGREED";
const REPORT_STATUS_READY_TO_CONFIRM = "READY_TO_CONFIRM";
const PAYOUT_STATUS_REQUESTED = "REQUESTED";
const PAYOUT_STATUS_PROCESSING = "PROCESSING";
const TX_STATUS_COMPLETED = "COMPLETED";
const TX_TYPE_ROYALTY = "ROYALTY";
const TX_TYPE_PAYOUT = "PAYOUT";
const TX_TYPE_REFUND = "REFUND";
const TX_TYPE_FEE = "FEE";
const FINANCE_TABLE_FALLBACKS = ["FinanceReport", "financeReport", "Transaction", "transaction", "payouts"];
const REPORT_PAYLOAD_DESCRIPTION = "Finance report payload";
const financeTableAvailabilityCache = new WeakMap<object, Map<string, Promise<boolean>>>();
const financeColumnAvailabilityCache = new WeakMap<object, Map<string, Promise<boolean>>>();

function getRepo<T = unknown>(prisma: PrismaClient, key: string): T | null {
  const repo = (prisma as unknown as Record<string, unknown>)[key];
  return repo ? (repo as T) : null;
}

function isTechnicalImportedRoyaltyTransaction(item: {
  type: string;
  metadata?: Prisma.JsonValue | null;
}): boolean {
  if (item.type !== TX_TYPE_ROYALTY || !item.metadata || typeof item.metadata !== "object" || Array.isArray(item.metadata)) {
    return false;
  }
  return typeof (item.metadata as Record<string, unknown>).importId === "string";
}

async function hasIcecreamTable(prisma: PrismaClient, tableName: string): Promise<boolean> {
  const rawClient = prisma as unknown as {
    $queryRaw?: (query: Prisma.Sql) => Promise<Array<{ exists: boolean }>>;
  };
  if (typeof rawClient.$queryRaw !== "function") return true;

  let clientCache = financeTableAvailabilityCache.get(prisma as object);
  if (!clientCache) {
    clientCache = new Map();
    financeTableAvailabilityCache.set(prisma as object, clientCache);
  }

  const cached = clientCache.get(tableName);
  if (cached) return cached;

  const probe = rawClient
    .$queryRaw(Prisma.sql`
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'icecream'
          AND table_name = ${tableName}
      ) AS "exists"
    `)
    .then((rows) => rows[0]?.exists === true)
    .catch(() => true);
  clientCache.set(tableName, probe);
  return probe;
}

async function hasIcecreamColumn(
  prisma: PrismaClient,
  tableName: string,
  columnName: string
): Promise<boolean> {
  const rawClient = prisma as unknown as {
    $queryRaw?: (query: Prisma.Sql) => Promise<Array<{ exists: boolean }>>;
  };
  if (typeof rawClient.$queryRaw !== "function") return true;

  let clientCache = financeColumnAvailabilityCache.get(prisma as object);
  if (!clientCache) {
    clientCache = new Map();
    financeColumnAvailabilityCache.set(prisma as object, clientCache);
  }

  const cacheKey = `${tableName}.${columnName}`;
  const cached = clientCache.get(cacheKey);
  if (cached) return cached;

  const probe = rawClient
    .$queryRaw(Prisma.sql`
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'icecream'
          AND table_name = ${tableName}
          AND column_name = ${columnName}
      ) AS "exists"
    `)
    .then((rows) => rows[0]?.exists === true)
    .catch(() => true);
  clientCache.set(cacheKey, probe);
  return probe;
}

async function aggregatePendingPayout(
  prisma: PrismaClient,
  payoutsRepo: {
    aggregate: (args: unknown) => Promise<{ _sum: { amount: Prisma.Decimal | number | null } }>;
  } | null,
  userId: string
): Promise<{ _sum: { amount: Prisma.Decimal | number | null } }> {
  if (!payoutsRepo) {
    return { _sum: { amount: 0 as Prisma.Decimal | number | null } };
  }

  const aggregateByLegacyConfirmed = () => payoutsRepo.aggregate({
    where: { userId, confirmed: false },
    _sum: { amount: true }
  });

  if (!(await hasIcecreamColumn(prisma, "payouts", "status"))) {
    return aggregateByLegacyConfirmed();
  }

  try {
    return await payoutsRepo.aggregate({
      where: { userId, status: { in: [PAYOUT_STATUS_REQUESTED, PAYOUT_STATUS_PROCESSING] } },
      _sum: { amount: true }
    });
  } catch (error) {
    if (isPrismaColumnMissingError(error, "payouts.status") || isPrismaColumnMissingError(error, "status")) {
      return aggregateByLegacyConfirmed();
    }
    throw error;
  }
}

async function writeBalanceAdminLogIfAvailable(
  prisma: PrismaClient | Prisma.TransactionClient,
  params: {
    userId: string;
    adminId: string;
    type: "CREDIT" | "DEBIT";
    amount: number;
    oldBalance: number;
    newBalance: number;
    comment: string | null;
  }
) {
  const repo = (prisma as unknown as {
    balance_admin_logs?: {
      create?: (args: {
        data: {
          id: string;
          user_id: string;
          admin_id: string;
          type: "CREDIT" | "DEBIT";
          amount: Prisma.Decimal;
          old_balance: Prisma.Decimal;
          new_balance: Prisma.Decimal;
          comment: string | null;
        };
      }) => Promise<unknown>;
    };
  }).balance_admin_logs;

  if (typeof repo?.create !== "function") {
    return;
  }

  try {
    await repo.create({
      data: {
        id: randomUUID(),
        user_id: params.userId,
        admin_id: params.adminId,
        type: params.type,
        amount: new Prisma.Decimal(params.amount),
        old_balance: new Prisma.Decimal(params.oldBalance),
        new_balance: new Prisma.Decimal(params.newBalance),
        comment: params.comment
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (
      message.includes("balance_admin_logs") ||
      message.includes("does not exist") ||
      message.includes("unknown")
    ) {
      return;
    }
    throw error;
  }
}

export function computeSettlementDelta(entries: SettlementTransactionEntry[]): number {
  return entries.reduce((sum, entry) => {
    const amount = Math.abs(toNumber(entry.amount));
    if (entry.type === TX_TYPE_REFUND) {
      return sum + amount;
    }
    if (entry.type === TX_TYPE_PAYOUT || entry.type === TX_TYPE_FEE) {
      return sum - amount;
    }
    return sum;
  }, 0);
}

export interface UserBalanceTotals {
  agreedReportsBalance: number;
  settlementDelta: number;
  /** Our expenses withheld from agreed reports: those reports count only what was paid out of them. */
  withheldExpenses: number;
  agreedBalance: number;
  pendingBalance: number;
  pendingPayout: number;
  availableToWithdraw: number;
}

export async function getUserBalanceTotals(
  prisma: PrismaClient,
  userId: string
): Promise<UserBalanceTotals> {
  const financeReportRepo = getRepo<
    {
      aggregate: (args: unknown) => Promise<{ _sum: { amount: Prisma.Decimal | number | null } }>;
      findMany?: (args: unknown) => Promise<unknown[]>;
    }
  >(prisma, "financeReport");
  const payoutsRepo = getRepo<
    { aggregate: (args: unknown) => Promise<{ _sum: { amount: Prisma.Decimal | number | null } }> }
  >(prisma, "payouts");
  const transactionRepo = getRepo<
    { findMany: (args: unknown) => Promise<Array<{ type: string; amount: Prisma.Decimal | number }>> }
  >(prisma, "transaction");

  let agreedReportsBalance = 0;
  let pendingBalance = 0;

  if (typeof financeReportRepo?.findMany === "function") {
    // Only the status decides where a report's money goes (agreed or awaiting confirmation), so the
    // stored line items are not read here: they weigh up to hundreds of KB per report.
    const reports = (await financeReportRepo.findMany({
      where: { userId },
      select: { amount: true, status: true }
    })) as Array<{ amount: Prisma.Decimal | number; status: string }>;
    for (const report of reports) {
      if (report.status === REPORT_STATUS_AGREED) {
        agreedReportsBalance += toNumber(report.amount);
      } else {
        pendingBalance += toNumber(report.amount);
      }
    }
  } else if (financeReportRepo) {
    const [agreedReportsRaw, pendingReportsRaw] = await Promise.all([
      financeReportRepo.aggregate({
        where: { userId, status: REPORT_STATUS_AGREED },
        _sum: { amount: true }
      }),
      financeReportRepo.aggregate({
        where: { userId, status: REPORT_STATUS_READY_TO_CONFIRM },
        _sum: { amount: true }
      })
    ]);
    agreedReportsBalance = toNumber(agreedReportsRaw._sum.amount);
    pendingBalance = toNumber(pendingReportsRaw._sum.amount);
  }

  // A generated production Prisma client always exposes these delegates. A
  // missing delegate is treated as an unavailable module, except for small
  // in-memory adapters used by callers that cannot model the full schema.
  if (!financeReportRepo || !transactionRepo) {
    throw new Error("Финансовые данные временно недоступны. Попробуйте позже.");
  }
  if (!payoutsRepo && typeof (prisma as { $queryRaw?: unknown }).$queryRaw === "function") {
    throw new Error("Финансовые данные временно недоступны. Попробуйте позже.");
  }
  if (!(await hasIcecreamTable(prisma, "payouts"))) {
    throw new Error("Финансовые данные временно недоступны: таблица payouts отсутствует.");
  }
  const pendingPayoutRaw = await aggregatePendingPayout(prisma, payoutsRepo, userId);
  const settlementRows = await transactionRepo.findMany({
    where: {
      userId,
      status: TX_STATUS_COMPLETED,
      type: { in: [TX_TYPE_PAYOUT, TX_TYPE_REFUND, TX_TYPE_FEE] }
    },
    select: { type: true, amount: true }
  });

  agreedReportsBalance = Number(agreedReportsBalance.toFixed(2));
  pendingBalance = Number(pendingBalance.toFixed(2));
  const pendingPayout = toNumber(pendingPayoutRaw._sum.amount);
  const settlementDelta = computeSettlementDelta(settlementRows as SettlementTransactionEntry[]);
  const expenses = await readArtistExpenses(prisma, userId).catch(() => null);
  const withheldExpenses = Number((expenses?.history.reduce((sum, entry) => sum + entry.writtenOff, 0) ?? 0).toFixed(2));
  const agreedBalance = Number((agreedReportsBalance + settlementDelta - withheldExpenses).toFixed(2));
  const availableToWithdraw = Math.max(0, agreedBalance - pendingPayout);

  return {
    agreedReportsBalance,
    settlementDelta,
    withheldExpenses,
    agreedBalance,
    pendingBalance,
    pendingPayout,
    availableToWithdraw
  };
}

export async function getUserFinanceView(
  prisma: PrismaClient,
  userId: string
): Promise<UserFinanceView> {
  const transactionRepo = getRepo<
    {
      findMany: (
        args: unknown
      ) => Promise<Array<{
        id: string;
        type: string;
        status: string;
        amount: Prisma.Decimal | number;
        description: string | null;
        createdAt: Date;
        processedAt: Date | null;
        metadata?: Prisma.JsonValue | null;
      }>>;
    }
  >(prisma, "transaction");

  const totals = await getUserBalanceTotals(prisma, userId);
  let reportsCount = 0;
  let reports: UserReportItem[] = [];
  let transactions = [];

  try {
    reports = await listUserReports(prisma, userId, { strict: true });
    reportsCount = reports.length;
  } catch (error) {
    if (!isAnyPrismaTableMissingError(error, FINANCE_TABLE_FALLBACKS)) {
      throw error;
    }
    reports = await listUserReports(prisma, userId);
    reportsCount = reports.length;
  }

  if (!transactionRepo) throw new Error("Финансовые данные временно недоступны.");
  transactions = await transactionRepo.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 100,
    // Keep this query compatible with older databases that do not have newer
    // optional columns such as transaction.payoutId yet.
    select: {
      id: true,
      type: true,
      status: true,
      amount: true,
      description: true,
      createdAt: true,
      processedAt: true,
      metadata: true
    }
  });

  const ledgerTransactions = transactions
    // Import rows are source data for a financial report, not settled money.
    // Their state is represented by the report and must not be shown as a
    // completed financial operation.
    .filter(
      (item) =>
        item.description !== REPORT_PAYLOAD_DESCRIPTION &&
        !isTechnicalImportedRoyaltyTransaction(item)
    )
    .map((item) => ({
      id: item.id,
      type: item.type as any,
      status: item.status as any,
      amount: toNumber(item.amount),
      description: item.description,
      createdAt: item.createdAt.toISOString(),
      processedAt: item.processedAt?.toISOString() ?? null
    }));

  const reportTransactions = reports.map((report) => ({
    id: `report:${report.id}`,
    type: "REPORT" as const,
    status: report.lifecycleState === "agreed" ? "COMPLETED" as const : "PENDING" as const,
    amount: report.amount,
    description: report.quarterLabel,
    createdAt: report.createdAt,
    processedAt: report.agreedAt,
    reportLifecycleState: report.lifecycleState
  }));

  return {
    agreedBalance: totals.agreedBalance,
    pendingBalance: totals.pendingBalance,
    pendingPayout: totals.pendingPayout,
    agreedReportsBalance: totals.agreedReportsBalance,
    settlementDelta: totals.settlementDelta,
    availableToWithdraw: totals.availableToWithdraw,
    reportsCount,
    transactions: [...ledgerTransactions, ...reportTransactions].sort(
      (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
    )
  };
}

export async function topUpUserBalanceByAdmin(params: {
  prisma: PrismaClient;
  adminId: string;
  userId: string;
  amount: number;
  comment?: string;
}) {
  const user = await params.prisma.user.findUnique({
    where: { id: params.userId },
    select: { id: true, balance: true }
  });
  if (!user) return { ok: false as const, error: "User not found" };

  const financeReportRepo = getRepo(params.prisma, "financeReport");
  const transactionRepo = getRepo(params.prisma, "transaction");
  const oldValue = Number(user.balance ?? 0);
  const newValue = oldValue + params.amount;

  if (!financeReportRepo || !transactionRepo) {
    await params.prisma.$transaction(async (tx) => {
      await tx.user.updateMany({
        where: { id: params.userId },
        data: {
          balance: newValue
        }
      });

      await writeBalanceAdminLogIfAvailable(tx, {
        userId: params.userId,
        adminId: params.adminId,
        type: "CREDIT",
        amount: params.amount,
        oldBalance: oldValue,
        newBalance: newValue,
        comment: params.comment?.trim() || "Пополнение баланса администратором"
      });

      await createAdminLog(tx, {
        adminId: params.adminId,
        action: "USER_BALANCE_TOPUP",
        targetType: "User",
        targetId: params.userId,
        oldValue: { agreedBalance: oldValue },
        newValue: { agreedBalance: newValue, amountDelta: params.amount },
        comment: params.comment
      });
    });

    return { ok: true as const };
  }

  const amountDecimal = new Prisma.Decimal(params.amount);
  const now = new Date();
  const { start, end } = monthRange(now);

  const oldTotals = await getUserBalanceTotals(params.prisma, params.userId);
  const financeOldValue = oldTotals.agreedBalance;
  const financeNewValue = financeOldValue + params.amount;

  await params.prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: params.userId },
      data: { balance: { increment: params.amount } }
    });
    await tx.financeReport.create({
      data: {
        id: randomUUID(),
        userId: params.userId,
        periodStart: start,
        periodEnd: end,
        amount: amountDecimal,
        status: REPORT_STATUS_AGREED,
        agreedAt: now,
        updatedAt: now
      }
    });
    try {
        await tx.transaction.create({
          data: {
            id: randomUUID(),
            userId: params.userId,
            amount: amountDecimal,
            type: TX_TYPE_ROYALTY,
            status: TX_STATUS_COMPLETED,
            description: params.comment?.trim() || "Пополнение баланса администратором",
            processedAt: now
          },
          select: { id: true }
        });
    } catch (error) {
      if (!isPrismaTableMissingError(error, "transaction")) {
        throw error;
      }
    }
    await createAdminLog(tx, {
      adminId: params.adminId,
      action: "USER_BALANCE_TOPUP",
      targetType: "User",
      targetId: params.userId,
      oldValue: { agreedBalance: financeOldValue },
      newValue: { agreedBalance: financeNewValue, amountDelta: params.amount },
      comment: params.comment
    });
  });

  return { ok: true as const };
}

export async function adjustUserBalanceByAdmin(params: {
  prisma: PrismaClient;
  adminId: string;
  userId: string;
  type: "credit" | "debit";
  amount: number;
  comment?: string;
}) {
  const user = await params.prisma.user.findUnique({
    where: { id: params.userId },
    select: { id: true, balance: true }
  });
  if (!user) return { ok: false as const, error: "User not found" };

  const normalizedComment = params.comment?.trim() || null;
  if (!normalizedComment) {
    return { ok: false as const, error: "Комментарий администратора обязателен." };
  }

  const transactionRepo = getRepo(params.prisma, "transaction");
  const financeReportRepo = getRepo(params.prisma, "financeReport");
  const oldValue = Number(user.balance ?? 0);
  const delta = params.type === "credit" ? params.amount : -params.amount;
  const newValue = oldValue + delta;

  if (!transactionRepo || (params.type === "credit" && !financeReportRepo)) {
    if (params.type === "debit" && newValue < 0) {
      return { ok: false as const, error: "Недостаточно средств для списания" };
    }
    await params.prisma.$transaction(async (tx) => {
      await tx.user.updateMany({
        where: { id: params.userId },
        data: {
          balance: newValue
        }
      });

      await writeBalanceAdminLogIfAvailable(tx, {
        userId: params.userId,
        adminId: params.adminId,
        type: params.type === "credit" ? "CREDIT" : "DEBIT",
        amount: params.amount,
        oldBalance: oldValue,
        newBalance: newValue,
        comment: normalizedComment
      });

      await createAdminLog(tx, {
        adminId: params.adminId,
        action: params.type === "credit" ? "USER_BALANCE_CREDIT" : "USER_BALANCE_DEBIT",
        targetType: "User",
        targetId: params.userId,
        oldValue: { agreedBalance: oldValue },
        newValue: { agreedBalance: newValue, amountDelta: delta },
        comment: normalizedComment
      });
    });

    return { ok: true as const };
  }

  const amountDecimal = new Prisma.Decimal(params.amount);
  const now = new Date();
  const { start, end } = monthRange(now);

  let insufficient: number | null = null;
  await params.prisma.$transaction(async (tx) => {
    // The real balance (agreed reports, payouts, earlier adjustments) decides, not the legacy
    // `user.balance` cache; open payout requests keep their money. One adjustment per user at a time.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`balance-adjust:${params.userId}`}, 0))`;
    if (params.type === "debit") {
      const totals = await getUserBalanceTotals(tx as unknown as PrismaClient, params.userId);
      if (params.amount > totals.availableToWithdraw + 0.005) {
        insufficient = totals.availableToWithdraw;
        return;
      }
    }
    await tx.user.update({
      where: { id: params.userId },
      data: { balance: { increment: delta } }
    });
    if (params.type === "credit") {
      await tx.financeReport.create({
        data: {
          id: randomUUID(),
          userId: params.userId,
          periodStart: start,
          periodEnd: end,
          amount: amountDecimal,
          status: REPORT_STATUS_AGREED,
          agreedAt: now,
          updatedAt: now
        }
      });
      try {
        await tx.transaction.create({
          data: {
            id: randomUUID(),
            userId: params.userId,
            amount: amountDecimal,
            type: TX_TYPE_ROYALTY,
            status: TX_STATUS_COMPLETED,
            description: normalizedComment,
            processedAt: now
          },
          select: { id: true }
        });
      } catch (error) {
        if (!isPrismaTableMissingError(error, "transaction")) {
          throw error;
        }
      }
    } else {
      try {
        await tx.transaction.create({
          data: {
            id: randomUUID(),
            userId: params.userId,
            amount: amountDecimal,
            type: TX_TYPE_FEE,
            status: TX_STATUS_COMPLETED,
            description: normalizedComment,
            processedAt: now
          },
          select: { id: true }
        });
      } catch (error) {
        if (!isPrismaTableMissingError(error, "transaction")) {
          throw error;
        }
      }
    }

    await writeBalanceAdminLogIfAvailable(tx, {
      userId: params.userId,
      adminId: params.adminId,
      type: params.type === "credit" ? "CREDIT" : "DEBIT",
      amount: params.amount,
      oldBalance: oldValue,
      newBalance: newValue,
      comment: normalizedComment
    });

    await createAdminLog(tx, {
      adminId: params.adminId,
      action:
        params.type === "credit"
          ? "USER_BALANCE_CREDIT"
          : "USER_BALANCE_DEBIT",
      targetType: "User",
      targetId: params.userId,
      oldValue: { agreedBalance: oldValue },
      newValue: { agreedBalance: newValue, amountDelta: delta },
      comment: normalizedComment
    });
  });

  if (insufficient !== null) {
    return {
      ok: false as const,
      error: `Недостаточно средств для списания: доступно ${Number(insufficient).toFixed(2)} ₽ с учётом открытых заявок на выплату.`
    };
  }

  return { ok: true as const };
}

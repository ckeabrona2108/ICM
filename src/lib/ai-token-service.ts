import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";

import {
  getAiPendingTokenBalance,
  incrementAiPendingTokenBalance
} from "@/lib/ai-studio-activation";
import { getAiStudioSubscriptionBonusTokensByTariffId, getAiTokenTopup } from "@/lib/ai-studio";
import { hasUserAiTokenBalanceColumn } from "@/lib/ai-token-balance-column";
import { isAnyPrismaColumnMissingError, isAnyPrismaTableMissingError } from "@/lib/prisma-errors";

export const aiTokenPackageCodeSchema = z.enum([
  "starter",
  "creator",
  "pro_creator",
  "studio",
  "mega_studio",
  "ultra_studio"
]);

/** A top-up of any sum: «custom:1500» is 1500 ₽. */
export const AI_TOKEN_CUSTOM_PACKAGE_PATTERN = /^custom:(\d{3,6})$/u;

export const aiTokenPurchaseRequestSchema = z.object({
  packageCode: z.union([
    aiTokenPackageCodeSchema,
    z.string().regex(AI_TOKEN_CUSTOM_PACKAGE_PATTERN, "Сумма пополнения указана неверно.")
  ]),
  returnPath: z.string().trim().min(1).max(500).optional()
});

export const adminAiTokenAdjustRequestSchema = z.object({
  userId: z.string().trim().min(1, "User id is required."),
  amount: z.number().int("Amount must be an integer."),
  reason: z.string().trim().min(3, "Reason is required.").max(500)
});

export type AiTokenPackageCode = z.infer<typeof aiTokenPackageCodeSchema>;

export interface AiTokenPackageRecord {
  id: string;
  /** A fixed package code, or «custom:<rub>» for a top-up of any sum. */
  code: string;
  name: string;
  tokenAmount: number;
  bonusTokens: number;
  priceRub: number;
  active: boolean;
}

export interface AiTokenTransactionRecord {
  id: string;
  userId: string;
  packageCode: string | null;
  type: string;
  amountTokens: number;
  amountRub: number | null;
  balanceAfter: number;
  description: string | null;
  createdAt: string;
}

export interface AiTokenMutationSuccess {
  ok: true;
  newBalance: number;
  transactionId: string;
}

export interface AiTokenMutationFailure {
  ok: false;
  error: string;
}

export interface AiPendingTokenMutationSuccess {
  ok: true;
  pendingBalance: number;
  totalTokens: number;
}

type AiTokenUserClient = Pick<PrismaClient, "user" | "ai_token_transactions" | "$queryRaw">;
type AiTokenMutationClient = Pick<
  PrismaClient,
  "user" | "ai_token_transactions" | "$queryRaw" | "$executeRawUnsafe"
> &
  Partial<Pick<PrismaClient, "$transaction">>;

export const AI_TOKEN_PACKAGE_FALLBACKS: AiTokenPackageRecord[] = [
  {
    id: "starter",
    code: "starter",
    name: "Starter",
    tokenAmount: 1000,
    bonusTokens: 0,
    priceRub: 500,
    active: true
  },
  {
    id: "creator",
    code: "creator",
    name: "Creator",
    tokenAmount: 2500,
    bonusTokens: 100,
    priceRub: 1250,
    active: true
  },
  {
    id: "pro_creator",
    code: "pro_creator",
    name: "Pro Creator",
    tokenAmount: 5000,
    bonusTokens: 300,
    priceRub: 2500,
    active: true
  },
  {
    id: "studio",
    code: "studio",
    name: "Studio",
    tokenAmount: 10000,
    bonusTokens: 1000,
    priceRub: 5000,
    active: true
  },
  {
    id: "mega_studio",
    code: "mega_studio",
    name: "Mega Studio",
    tokenAmount: 15000,
    bonusTokens: 2000,
    priceRub: 7500,
    active: true
  },
  {
    id: "ultra_studio",
    code: "ultra_studio",
    name: "Ultra Studio",
    tokenAmount: 20000,
    bonusTokens: 3000,
    priceRub: 10000,
    active: true
  },
];

function toInteger(value: Prisma.Decimal | number | null | undefined): number {
  return Math.trunc(Number(value ?? 0));
}

async function readFallbackPackages(
  prisma: Pick<PrismaClient, "$queryRaw"> & Partial<Pick<PrismaClient, "ai_token_packages">>
): Promise<AiTokenPackageRecord[]> {
  const db = prisma as Record<string, unknown> & Partial<PrismaClient>;
  if (!db.ai_token_packages || typeof (db.ai_token_packages as { findMany?: unknown }).findMany !== "function") {
    return AI_TOKEN_PACKAGE_FALLBACKS;
  }

  try {
    const aiTokenPackages = prisma.ai_token_packages;
    if (!aiTokenPackages) {
      return AI_TOKEN_PACKAGE_FALLBACKS;
    }

    const rows = await aiTokenPackages.findMany({
      where: { active: true },
      orderBy: { price_rub: "asc" }
    });

    const rowsByCode = new Map(
      rows
        .map((row) => [row.code, row] as const)
        .filter(([code]) => aiTokenPackageCodeSchema.safeParse(code).success)
    );

    return AI_TOKEN_PACKAGE_FALLBACKS.map((fallback) => {
      const row = rowsByCode.get(fallback.code);
      if (!row) return fallback;
      return {
        id: row.id,
        code: aiTokenPackageCodeSchema.parse(row.code),
        name: fallback.name,
        tokenAmount: fallback.tokenAmount,
        bonusTokens: fallback.bonusTokens,
        priceRub: fallback.priceRub,
        active: row.active
      };
    });
  } catch (error) {
    if (isAnyPrismaTableMissingError(error, ["ai_token_packages"])) {
      return AI_TOKEN_PACKAGE_FALLBACKS;
    }
    throw error;
  }
}

export async function listAiTokenPackages(
  prisma: Pick<PrismaClient, "$queryRaw"> & Partial<Pick<PrismaClient, "ai_token_packages">>
): Promise<AiTokenPackageRecord[]> {
  return readFallbackPackages(prisma);
}

export async function getAiTokenPackage(
  prisma: Pick<PrismaClient, "$queryRaw"> & Partial<Pick<PrismaClient, "ai_token_packages">>,
  packageCode: string
): Promise<AiTokenPackageRecord | null> {
  const custom = AI_TOKEN_CUSTOM_PACKAGE_PATTERN.exec(packageCode.trim());
  if (custom) {
    const topup = getAiTokenTopup(Number(custom[1]));
    if (!topup) return null;
    return {
      id: `custom:${topup.rub}`,
      code: `custom:${topup.rub}`,
      name: `${new Intl.NumberFormat("ru-RU").format(topup.rub)} ₽`,
      tokenAmount: topup.baseTokens,
      bonusTokens: topup.bonusTokens,
      priceRub: topup.rub,
      active: true
    };
  }

  const parsedCode = aiTokenPackageCodeSchema.safeParse(packageCode);
  if (!parsedCode.success) return null;

  const packages = await listAiTokenPackages(prisma);
  return packages.find((item) => item.code === parsedCode.data) ?? null;
}

export async function listAiTokenTransactions(
  prisma: PrismaClient,
  userId: string,
  take = 50
): Promise<AiTokenTransactionRecord[]> {
  try {
    const rows = await prisma.ai_token_transactions.findMany({
      where: { user_id: userId },
      orderBy: { created_at: "desc" },
      take,
      select: {
        id: true,
        user_id: true,
        package_code: true,
        type: true,
        amount_tokens: true,
        amount_rub: true,
        balance_after: true,
        description: true,
        created_at: true
      }
    });

    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      packageCode: row.package_code,
      type: row.type,
      amountTokens: row.amount_tokens,
      amountRub: row.amount_rub ?? null,
      balanceAfter: row.balance_after,
      description: row.description ?? null,
      createdAt: row.created_at.toISOString()
    }));
  } catch (error) {
    if (isAnyPrismaTableMissingError(error, ["ai_token_transactions"])) {
      return [];
    }
    throw error;
  }
}

export async function getAiTokenBalance(
  prisma: AiTokenUserClient,
  userId: string
): Promise<number> {
  if (await hasUserAiTokenBalanceColumn(prisma)) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { aiTokenBalance: true }
      });

      return toInteger(user?.aiTokenBalance);
    } catch (error) {
      if (isAnyPrismaColumnMissingError(error, ["user.aiTokenBalance", "aiTokenBalance"])) {
        // Fall through to ledger mode.
      } else {
        throw error;
      }
    }
  }

  try {
    const rows = await prisma.ai_token_transactions.findMany({
      where: { user_id: userId },
      orderBy: { created_at: "desc" },
      take: 1,
      select: { balance_after: true }
    });

    return toInteger(rows[0]?.balance_after);
  } catch (error) {
    if (isAnyPrismaTableMissingError(error, ["ai_token_transactions"])) {
      return 0;
    }
    throw error;
  }
}

export async function getUserAiPendingTokenBalance(
  prisma: PrismaClient,
  userId: string
): Promise<number> {
  return getAiPendingTokenBalance(prisma, userId);
}

type AiTokenTransactionColumnAvailability = {
  description: boolean;
  metadata: boolean;
  generationId: boolean;
};

type AiTokenSchemaBootstrapClient = Pick<PrismaClient, "$executeRawUnsafe" | "$queryRaw">;

async function ensureAiTokenStorageSchema(prisma: AiTokenSchemaBootstrapClient): Promise<void> {
  if (typeof prisma.$executeRawUnsafe !== "function") {
    return;
  }

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "icecream"."ai_token_transactions" (
      "id" UUID NOT NULL DEFAULT gen_random_uuid(),
      "user_id" UUID NOT NULL,
      "package_code" TEXT,
      "type" TEXT NOT NULL,
      "amount_tokens" INTEGER NOT NULL,
      "amount_rub" DOUBLE PRECISION,
      "balance_after" INTEGER NOT NULL,
      "generation_id" UUID,
      "description" TEXT,
      "metadata" JSONB,
      "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ai_token_transactions_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "ai_token_transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "icecream"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ai_token_transactions_user_id_created_at_idx"
    ON "icecream"."ai_token_transactions"("user_id", "created_at")
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "icecream"."ai_token_transactions"
      ADD COLUMN IF NOT EXISTS "description" TEXT,
      ADD COLUMN IF NOT EXISTS "metadata" JSONB,
      ADD COLUMN IF NOT EXISTS "generation_id" UUID
  `);
}

async function getAiTokenTransactionColumnAvailability(
  prisma: Pick<PrismaClient, "$queryRaw">
): Promise<AiTokenTransactionColumnAvailability> {
  if (typeof prisma.$queryRaw !== "function") {
    return {
      description: true,
      metadata: true,
      generationId: true
    };
  }

  try {
    const rows = await prisma.$queryRaw<Array<{ column_name: string }>>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'icecream'
        AND table_name = 'ai_token_transactions'
        AND column_name IN ('description', 'metadata', 'generation_id')
    `;

    const columns = new Set(rows.map((row) => row.column_name.toLowerCase()));
    return {
      description: columns.has("description"),
      metadata: columns.has("metadata"),
      generationId: columns.has("generation_id")
    };
  } catch {
    return {
      description: false,
      metadata: false,
      generationId: false
    };
  }
}

function buildAiTokenTransactionData(
  data: {
    user_id: string;
    package_code: string | null;
    type: string;
    amount_tokens: number;
    amount_rub: number | null;
    balance_after: number;
    generation_id?: string | null;
    description?: string | null;
    metadata?: Prisma.InputJsonValue | Prisma.JsonNullValueInput;
  },
  availability: AiTokenTransactionColumnAvailability
): Parameters<PrismaClient["ai_token_transactions"]["create"]>[0]["data"] {
  const payload: Record<string, unknown> = {
    user_id: data.user_id,
    package_code: data.package_code,
    type: data.type,
    amount_tokens: data.amount_tokens,
    amount_rub: data.amount_rub,
    balance_after: data.balance_after
  };

  if (availability.generationId && data.generation_id !== undefined) {
    payload.generation_id = data.generation_id;
  }
  if (availability.description && data.description !== undefined) {
    payload.description = data.description;
  }
  if (availability.metadata && data.metadata !== undefined) {
    payload.metadata = data.metadata;
  }

  return payload as Parameters<PrismaClient["ai_token_transactions"]["create"]>[0]["data"];
}

function buildAiTokenTransactionDataMinimal(data: {
  user_id: string;
  package_code: string | null;
  type: string;
  amount_tokens: number;
  amount_rub: number | null;
  balance_after: number;
}): Parameters<PrismaClient["ai_token_transactions"]["create"]>[0]["data"] {
  return {
    user_id: data.user_id,
    package_code: data.package_code,
    type: data.type,
    amount_tokens: data.amount_tokens,
    amount_rub: data.amount_rub,
    balance_after: data.balance_after
  };
}

function isCompatibilityFallbackError(error: unknown): boolean {
  if (isAnyPrismaColumnMissingError(error, ["user.aiTokenBalance", "aiTokenBalance"])) {
    return true;
  }
  if (isAnyPrismaTableMissingError(error, ["ai_token_transactions", "user"])) {
    return true;
  }

  const message = error instanceof Error ? error.message : String(error ?? "");
  return /25P02|current transaction is aborted|column .* does not exist|relation .* does not exist|unknown column|has no column|missing column/i.test(
    message
  );
}

function isDuplicateTopupGrantError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return true;
  }

  const message = error instanceof Error ? error.message : String(error ?? "");
  return /duplicate key value violates unique constraint|unique constraint/i.test(message);
}

async function findAiTokenTransactionByOrderId(
  prisma: Pick<PrismaClient, "$queryRaw">,
  orderId: string
): Promise<{ id: string; balanceAfter: number } | null> {
  try {
    const rows = await prisma.$queryRaw<Array<{ id: string; balance_after: number }>>`
      SELECT "id", "balance_after"
      FROM "icecream"."ai_token_transactions"
      WHERE "metadata"->>'orderId' = ${orderId}
      ORDER BY "created_at" DESC
      LIMIT 1
    `;

    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      balanceAfter: toInteger(row.balance_after)
    };
  } catch (error) {
    if (isAnyPrismaTableMissingError(error, ["ai_token_transactions"])) {
      return null;
    }
    if (isAnyPrismaColumnMissingError(error, ["ai_token_transactions.metadata", "metadata"])) {
      return null;
    }
    throw error;
  }
}

async function applyAiTokenMutationInTransaction(params: {
  client: AiTokenMutationClient;
  userId: string;
  delta: number;
  transactionData: {
    user_id: string;
    package_code: string | null;
    type: string;
    amount_tokens: number;
    amount_rub: number | null;
    balance_after: number;
    generation_id?: string | null;
    description?: string | null;
    metadata?: Prisma.InputJsonValue | Prisma.JsonNullValueInput;
  };
  minimal?: boolean;
}): Promise<AiTokenMutationSuccess> {
  const hasBalanceColumn = await hasUserAiTokenBalanceColumn(params.client);
  const currentBalance = await getAiTokenBalance(params.client, params.userId);
  const nextBalance = currentBalance + params.delta;
  if (nextBalance < 0) {
    throw new Error("Insufficient AI token balance.");
  }

  const transactionData = {
    ...params.transactionData,
    balance_after: nextBalance
  };

  const shouldUseLedgerOnly = params.minimal || !hasBalanceColumn;
  if (!shouldUseLedgerOnly) {
    try {
      if (params.delta > 0) {
        await params.client.user.update({
          where: { id: params.userId },
          data: {
            aiTokenBalance: {
              increment: params.delta
            }
          }
        });
      } else {
        const affected = await params.client.user.updateMany({
          where: {
            id: params.userId,
            aiTokenBalance: {
              gte: Math.abs(params.delta)
            }
          },
          data: {
            aiTokenBalance: {
              decrement: Math.abs(params.delta)
            }
          }
        });

        if (affected.count === 0) {
          throw new Error("Insufficient AI token balance.");
        }
      }
    } catch (error) {
      if (!isAnyPrismaColumnMissingError(error, ["user.aiTokenBalance", "aiTokenBalance"])) {
        throw error;
      }
      throw error;
    }
  }

  const columnAvailability = params.minimal
    ? { description: false, metadata: false, generationId: false }
    : await getAiTokenTransactionColumnAvailability(params.client);
  const data = params.minimal
    ? buildAiTokenTransactionDataMinimal(transactionData)
    : buildAiTokenTransactionData(transactionData, columnAvailability);
  const created = await params.client.ai_token_transactions.create({ data });

  return {
    ok: true,
    newBalance: nextBalance,
    transactionId: created.id
  };
}

async function runAiTokenMutationWithFallback(params: {
  prisma: AiTokenMutationClient;
  userId: string;
  delta: number;
  transactionData: {
    user_id: string;
    package_code: string | null;
    type: string;
    amount_tokens: number;
    amount_rub: number | null;
    balance_after: number;
    generation_id?: string | null;
    description?: string | null;
    metadata?: Prisma.InputJsonValue | Prisma.JsonNullValueInput;
  };
}): Promise<AiTokenMutationSuccess> {
  await ensureAiTokenStorageSchema(params.prisma);
  const applyMutation = async (minimal = false) => {
    if (typeof params.prisma.$transaction === "function") {
      return params.prisma.$transaction(async (tx) =>
        applyAiTokenMutationInTransaction({
          client: tx,
          userId: params.userId,
          delta: params.delta,
          transactionData: params.transactionData,
          minimal
        })
      );
    }

    return applyAiTokenMutationInTransaction({
      client: params.prisma,
      userId: params.userId,
      delta: params.delta,
      transactionData: params.transactionData,
      minimal
    });
  };

  try {
    return await applyMutation(false);
  } catch (error) {
    if (!isCompatibilityFallbackError(error)) {
      throw error;
    }

    return await applyMutation(true);
  }
}

export async function buyAiTokensInTestMode(params: {
  prisma: PrismaClient;
  userId: string;
  packageCode: string;
}): Promise<AiTokenMutationSuccess | AiTokenMutationFailure> {
  const tokenPackage = await getAiTokenPackage(params.prisma, params.packageCode);
  if (!tokenPackage) {
    return { ok: false as const, error: "Пакет токенов не найден." };
  }

  try {
    const user = await params.prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true }
    });
    if (!user) {
      return { ok: false as const, error: "Пользователь не найден." };
    }

    const totalTokens = tokenPackage.tokenAmount + tokenPackage.bonusTokens;

    const mutation = await runAiTokenMutationWithFallback({
      prisma: params.prisma,
      userId: params.userId,
      delta: totalTokens,
      transactionData: {
        user_id: params.userId,
        package_code: tokenPackage.code,
        type: "topup",
        amount_tokens: totalTokens,
        amount_rub: tokenPackage.priceRub,
        balance_after: 0,
        description:
          tokenPackage.bonusTokens > 0
            ? `Тестовое пополнение пакета ${tokenPackage.name} (+${tokenPackage.bonusTokens} бонусных токенов)`
            : `Тестовое пополнение пакета ${tokenPackage.name}`,
        metadata: {
          mode: "test",
          packageCode: tokenPackage.code,
          packageName: tokenPackage.name,
          baseTokens: tokenPackage.tokenAmount,
          bonusTokens: tokenPackage.bonusTokens,
          totalTokens,
          source: "ai-studio"
        }
      }
    });

    return mutation;
  } catch (error) {
    if (error instanceof Error && error.message === "User not found") {
      return { ok: false as const, error: "Пользователь не найден." };
    }
    throw error;
  }
}

export async function grantAiTokensForPaidPackage(params: {
  prisma: AiTokenMutationClient;
  userId: string;
  packageCode: string;
  providerPaymentId?: string | null;
  orderId?: string | null;
}): Promise<AiTokenMutationSuccess | AiTokenMutationFailure> {
  const tokenPackage = await getAiTokenPackage(params.prisma, params.packageCode);
  if (!tokenPackage) {
    return { ok: false as const, error: "Пакет токенов не найден." };
  }

  try {
    const user = await params.prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true }
    });
    if (!user) {
      return { ok: false as const, error: "Пользователь не найден." };
    }

    const totalTokens = tokenPackage.tokenAmount + tokenPackage.bonusTokens;

    try {
      return await runAiTokenMutationWithFallback({
        prisma: params.prisma,
        userId: params.userId,
        delta: totalTokens,
        transactionData: {
          user_id: params.userId,
          package_code: tokenPackage.code,
          type: "topup",
          amount_tokens: totalTokens,
          amount_rub: tokenPackage.priceRub,
          balance_after: 0,
          description:
            tokenPackage.bonusTokens > 0
              ? `Покупка пакета ${tokenPackage.name} (+${tokenPackage.bonusTokens} бонусных токенов)`
              : `Покупка пакета ${tokenPackage.name}`,
          metadata: {
            mode: "payment",
            source: "ai-studio",
            packageCode: tokenPackage.code,
            packageName: tokenPackage.name,
            baseTokens: tokenPackage.tokenAmount,
            bonusTokens: tokenPackage.bonusTokens,
            totalTokens,
            providerPaymentId: params.providerPaymentId ?? null,
            orderId: params.orderId ?? null
          }
        }
      });
    } catch (error) {
      if (params.orderId && isDuplicateTopupGrantError(error)) {
        const existing = await findAiTokenTransactionByOrderId(params.prisma, params.orderId);
        if (existing) {
          return {
            ok: true,
            newBalance: existing.balanceAfter,
            transactionId: existing.id
          };
        }
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof Error && error.message === "User not found") {
      return { ok: false as const, error: "Пользователь не найден." };
    }
    throw error;
  }
}

export async function queueAiTokensForPaidPackage(params: {
  prisma: AiTokenMutationClient;
  userId: string;
  packageCode: string;
}): Promise<AiPendingTokenMutationSuccess | AiTokenMutationFailure> {
  const tokenPackage = await getAiTokenPackage(params.prisma, params.packageCode);
  if (!tokenPackage) {
    return { ok: false as const, error: "Пакет токенов не найден." };
  }

  const user = await params.prisma.user.findUnique({
    where: { id: params.userId },
    select: { id: true }
  });
  if (!user) {
    return { ok: false as const, error: "Пользователь не найден." };
  }

  const totalTokens = tokenPackage.tokenAmount + tokenPackage.bonusTokens;
  const pendingBalance = await incrementAiPendingTokenBalance({
    prisma: params.prisma,
    userId: params.userId,
    amount: totalTokens
  });

  return {
    ok: true,
    pendingBalance,
    totalTokens
  };
}

export async function queueAiTokensForSubscriptionBonus(params: {
  prisma: AiTokenMutationClient;
  userId: string;
  tariffId: string;
  billingPeriod?: "monthly" | "yearly";
}): Promise<AiPendingTokenMutationSuccess | AiTokenMutationFailure> {
  const bonusTokens = getAiStudioSubscriptionBonusTokensByTariffId(params.tariffId, params.billingPeriod ?? "monthly");
  if (bonusTokens <= 0) {
    return {
      ok: true,
      pendingBalance: await getAiPendingTokenBalance(params.prisma, params.userId),
      totalTokens: 0
    };
  }

  const user = await params.prisma.user.findUnique({
    where: { id: params.userId },
    select: { id: true }
  });
  if (!user) {
    return { ok: false as const, error: "Пользователь не найден." };
  }

  const pendingBalance = await incrementAiPendingTokenBalance({
    prisma: params.prisma,
    userId: params.userId,
    amount: bonusTokens
  });

  return {
    ok: true,
    pendingBalance,
    totalTokens: bonusTokens
  };
}

// ---------------------------------------------------------------------------
// Monthly subscription tokens.
// PRO and ENTERPRISE get an allowance every month (yearly plans too). The allowance shares the one
// balance with bought tokens, is spent first, and what is left of it burns when the month ends, so it
// never piles up. Months run from the subscription's end date backwards (or by calendar month when the
// admin granted a plan without an end date). Everything is kept in the ledger: a grant row with
// mode "subscription_month" per month, and a "subscription_expire" row that burns its leftover.
// ---------------------------------------------------------------------------

const SUBSCRIPTION_MONTH_MODE = "subscription_month";
const SUBSCRIPTION_EXPIRE_MODE = "subscription_expire";

function addUtcMonths(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      year,
      month,
      Math.min(date.getUTCDate(), lastDay),
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds()
    )
  );
}

/** The subscription month that contains `now`. */
export function getSubscriptionTokenPeriod(expiresAt: Date | null, now = new Date()): { start: Date; end: Date; key: string } {
  if (!expiresAt || expiresAt.getTime() <= now.getTime()) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    return { start, end, key: start.toISOString().slice(0, 10) };
  }
  let monthsBack = 0;
  // A year plan has 12 months; the cap only guards against absurd end dates.
  while (monthsBack < 600 && addUtcMonths(expiresAt, -(monthsBack + 1)).getTime() > now.getTime()) {
    monthsBack += 1;
  }
  const end = addUtcMonths(expiresAt, -monthsBack);
  const start = addUtcMonths(expiresAt, -(monthsBack + 1));
  return { start, end, key: start.toISOString().slice(0, 10) };
}

function subscriptionAllowanceTariff(user: {
  isSubscribed: boolean | null;
  subscribeLevel: string | null;
  expiresAt: Date | null;
}, now: Date): "pro" | "enterprise" | null {
  if (!user.isSubscribed) return null;
  if (user.expiresAt && user.expiresAt.getTime() <= now.getTime()) return null;
  if (user.subscribeLevel === "professional") return "pro";
  if (user.subscribeLevel === "enterprise" || user.subscribeLevel === "premium") return "enterprise";
  return null;
}

type SubscriptionMonthGrantRow = {
  id: string;
  amount_tokens: number;
  created_at: Date;
  period_key: string | null;
  period_end: string | null;
  expired: boolean;
};

async function findLastSubscriptionMonthGrant(client: Pick<PrismaClient, "$queryRaw">, userId: string) {
  const rows = await client.$queryRaw<SubscriptionMonthGrantRow[]>`
    SELECT t."id", t."amount_tokens", t."created_at",
      t."metadata"->>'periodKey' AS "period_key",
      t."metadata"->>'periodEnd' AS "period_end",
      EXISTS (
        SELECT 1 FROM "icecream"."ai_token_transactions" e
        WHERE e."user_id" = t."user_id"
          AND e."metadata"->>'mode' = ${SUBSCRIPTION_EXPIRE_MODE}
          AND e."metadata"->>'grantId' = t."id"::text
      ) AS "expired"
    FROM "icecream"."ai_token_transactions" t
    WHERE t."user_id" = CAST(${userId} AS uuid)
      AND t."metadata"->>'mode' = ${SUBSCRIPTION_MONTH_MODE}
    ORDER BY t."created_at" DESC
    LIMIT 1
  `;
  return rows[0] ?? null;
}

/** What is left of a month's allowance: the allowance minus what was spent since it came in. */
async function subscriptionGrantRemaining(
  client: Pick<PrismaClient, "$queryRaw">,
  userId: string,
  grant: SubscriptionMonthGrantRow,
  until: Date | null
): Promise<number> {
  const rows = await client.$queryRaw<Array<{ spent: number | null }>>`
    SELECT COALESCE(SUM(-"amount_tokens"), 0)::int AS "spent"
    FROM "icecream"."ai_token_transactions"
    WHERE "user_id" = CAST(${userId} AS uuid)
      AND "type" IN ('generation', 'chat', 'generation_refund')
      AND "created_at" > ${grant.created_at}
      AND (${until}::timestamp IS NULL OR "created_at" < ${until}::timestamp)
  `;
  const spent = Math.max(0, Number(rows[0]?.spent ?? 0));
  return Math.max(0, Math.min(grant.amount_tokens, grant.amount_tokens - spent));
}

async function lockSubscriptionTokens(client: Pick<PrismaClient, "$queryRaw">, userId: string) {
  await client.$queryRaw`SELECT 1 AS "locked" FROM (SELECT pg_advisory_xact_lock(hashtext(${`ai-subscription-tokens:${userId}`}))) AS "lock"`;
}

export type SubscriptionTokenStatus = {
  /** Monthly allowance of the current plan, 0 without PRO/ENTERPRISE. */
  allowance: number;
  /** Allowance tokens still left this month. */
  remaining: number;
  /** When the leftover burns and a new allowance comes. */
  periodEnd: string | null;
};

/**
 * Burns last month's leftover and grants this month's allowance when due. Idempotent; must run
 * inside a transaction (it takes a per-user advisory lock).
 */
async function syncSubscriptionTokensInTransaction(
  client: AiTokenMutationClient,
  userId: string,
  options: { now?: Date; orderId?: string | null; providerPaymentId?: string | null } = {}
): Promise<SubscriptionTokenStatus & { grantedTransactionId: string | null }> {
  const now = options.now ?? new Date();
  await lockSubscriptionTokens(client, userId);
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { isSubscribed: true, subscribeLevel: true, expiresAt: true }
  });
  if (!user) throw new Error("User not found");

  const tariff = subscriptionAllowanceTariff(user, now);
  const allowance = tariff ? getAiStudioSubscriptionBonusTokensByTariffId(tariff) : 0;
  const period = getSubscriptionTokenPeriod(tariff ? user.expiresAt : null, now);
  let last = await findLastSubscriptionMonthGrant(client, userId);

  // Burn the leftover when its month is over, or when the plan moved to another month or ended.
  if (last && !last.expired) {
    const lastEnd = last.period_end ? new Date(last.period_end) : null;
    const monthOver = !lastEnd || lastEnd.getTime() <= now.getTime();
    const replaced = Boolean(tariff) && last.period_key !== period.key;
    if (monthOver || replaced) {
      const leftover = await subscriptionGrantRemaining(client, userId, last, monthOver ? lastEnd : null);
      const balance = await getAiTokenBalance(client, userId);
      const burn = Math.min(leftover, balance);
      if (burn > 0) {
        await applyAiTokenMutationInTransaction({
          client,
          userId,
          delta: -burn,
          transactionData: {
            user_id: userId,
            package_code: null,
            type: SUBSCRIPTION_EXPIRE_MODE,
            amount_tokens: -burn,
            amount_rub: null,
            balance_after: 0,
            description: "Сгорели неиспользованные токены подписки за прошлый месяц",
            metadata: { mode: SUBSCRIPTION_EXPIRE_MODE, grantId: last.id, periodKey: last.period_key }
          }
        });
        last = { ...last, expired: true };
      } else if (monthOver || replaced) {
        last = { ...last, expired: true };
      }
    }
  }

  let grantedTransactionId: string | null = null;
  if (tariff && allowance > 0 && (!last || last.period_key !== period.key)) {
    const granted = await applyAiTokenMutationInTransaction({
      client,
      userId,
      delta: allowance,
      transactionData: {
        user_id: userId,
        package_code: null,
        type: "topup",
        amount_tokens: allowance,
        amount_rub: null,
        balance_after: 0,
        description: `Токены подписки ${tariff.toUpperCase()} на месяц`,
        metadata: {
          mode: SUBSCRIPTION_MONTH_MODE,
          source: "subscription",
          tariffId: tariff,
          periodKey: period.key,
          periodEnd: period.end.toISOString(),
          bonusTokens: allowance,
          orderId: options.orderId ?? null,
          providerPaymentId: options.providerPaymentId ?? null
        }
      }
    });
    grantedTransactionId = granted.transactionId;
    return { allowance, remaining: allowance, periodEnd: period.end.toISOString(), grantedTransactionId };
  }

  if (!tariff || !last || last.period_key !== period.key || last.expired) {
    return { allowance, remaining: 0, periodEnd: tariff ? period.end.toISOString() : null, grantedTransactionId };
  }
  const remaining = Math.min(
    await subscriptionGrantRemaining(client, userId, last, null),
    await getAiTokenBalance(client, userId)
  );
  return { allowance, remaining, periodEnd: period.end.toISOString(), grantedTransactionId };
}

/** Brings this month's subscription tokens up to date; safe to call on every page load. */
export async function syncSubscriptionTokens(prisma: PrismaClient, userId: string): Promise<SubscriptionTokenStatus | null> {
  try {
    await ensureAiTokenStorageSchema(prisma);
    const status = await prisma.$transaction((tx) => syncSubscriptionTokensInTransaction(tx, userId));
    return { allowance: status.allowance, remaining: status.remaining, periodEnd: status.periodEnd };
  } catch (error) {
    console.error("[ai-tokens] subscription_sync_failed", {
      userId,
      error: error instanceof Error ? error.message : String(error)
    });
    return null;
  }
}

export async function grantAiTokensForSubscriptionBonus(params: {
  prisma: AiTokenMutationClient;
  userId: string;
  tariffId: string;
  billingPeriod?: "monthly" | "yearly";
  providerPaymentId?: string | null;
  orderId?: string | null;
}): Promise<AiTokenMutationSuccess | AiTokenMutationFailure> {
  const bonusTokens = getAiStudioSubscriptionBonusTokensByTariffId(params.tariffId, params.billingPeriod ?? "monthly");
  if (bonusTokens <= 0) {
    return { ok: true, newBalance: await getAiTokenBalance(params.prisma, params.userId), transactionId: "subscription-bonus-none" };
  }

  try {
    if (params.orderId) {
      const existing = await findAiTokenTransactionByOrderId(params.prisma, params.orderId);
      if (existing) {
        return {
          ok: true,
          newBalance: existing.balanceAfter,
          transactionId: existing.id
        };
      }
    }

    const user = await params.prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true }
    });
    if (!user) {
      return { ok: false as const, error: "Пользователь не найден." };
    }

    // The payment only starts the subscription month: the same sync later burns the leftover and
    // grants the next months, so an early renewal never doubles a month.
    await ensureAiTokenStorageSchema(params.prisma);
    const sync = (client: AiTokenMutationClient) =>
      syncSubscriptionTokensInTransaction(client, params.userId, {
        orderId: params.orderId ?? null,
        providerPaymentId: params.providerPaymentId ?? null
      });
    const status =
      typeof params.prisma.$transaction === "function"
        ? await params.prisma.$transaction((tx) => sync(tx))
        : await sync(params.prisma);
    return {
      ok: true,
      newBalance: await getAiTokenBalance(params.prisma, params.userId),
      transactionId: status.grantedTransactionId ?? "subscription-month-already-granted"
    };
  } catch (error) {
    if (error instanceof Error && error.message === "User not found") {
      return { ok: false as const, error: "Пользователь не найден." };
    }
    throw error;
  }
}

export async function adjustAiTokensByAdmin(params: {
  prisma: AiTokenMutationClient;
  adminId: string;
  userId: string;
  amount: number;
  reason: string;
}): Promise<AiTokenMutationSuccess | AiTokenMutationFailure> {
  if (params.amount === 0) {
    return { ok: false as const, error: "Amount must not be zero." };
  }

  try {
    const user = await params.prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true }
    });
    if (!user) {
      return { ok: false as const, error: "Пользователь не найден." };
    }

    const mutation = await runAiTokenMutationWithFallback({
      prisma: params.prisma,
      userId: params.userId,
      delta: params.amount,
      transactionData: {
        user_id: params.userId,
        package_code: null,
        type: "admin_adjustment",
        amount_tokens: params.amount,
        amount_rub: null,
        balance_after: 0,
        description: `Админское изменение баланса: ${params.reason}`,
        metadata: {
          adminId: params.adminId,
          reason: params.reason,
          amount: params.amount
        }
      }
    });

    return mutation;
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "User not found") {
        return { ok: false as const, error: "Пользователь не найден." };
      }
      if (error.message === "Insufficient AI token balance.") {
        return { ok: false as const, error: "Нельзя списать больше токенов, чем есть на балансе." };
      }
    }
    throw error;
  }
}

/** Tokens given as a gift (New Year lucky wheel and the like), never taken back. */
export async function grantAiTokensAsGift(params: {
  prisma: AiTokenMutationClient;
  userId: string;
  amount: number;
  description: string;
  metadata?: Prisma.InputJsonValue;
}): Promise<AiTokenMutationSuccess> {
  return runAiTokenMutationWithFallback({
    prisma: params.prisma,
    userId: params.userId,
    delta: params.amount,
    transactionData: {
      user_id: params.userId,
      package_code: null,
      type: "gift",
      amount_tokens: params.amount,
      amount_rub: null,
      balance_after: 0,
      description: params.description,
      metadata: params.metadata ?? {}
    }
  });
}

export async function spendAiTokensForGeneration(params: {
  prisma: PrismaClient;
  userId: string;
  amount: number;
  generationId: string;
  section: string;
  modelCode: string;
  modelName?: string | null;
  prompt?: string | null;
  metadata?: Prisma.InputJsonValue | Prisma.JsonNullValueInput;
}): Promise<AiTokenMutationSuccess | AiTokenMutationFailure> {
  if (params.amount <= 0) {
    return { ok: false as const, error: "Amount must be positive." };
  }

  const extraMetadata =
    params.metadata && typeof params.metadata === "object" && !Array.isArray(params.metadata)
      ? (params.metadata as Record<string, unknown>)
      : {};

  // Start this month's subscription tokens first, so they are spent before bought ones.
  await syncSubscriptionTokens(params.prisma, params.userId);

  try {
    const user = await params.prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true }
    });
    if (!user) {
      return { ok: false as const, error: "Пользователь не найден." };
    }

    const mutation = await runAiTokenMutationWithFallback({
      prisma: params.prisma,
      userId: params.userId,
      delta: -params.amount,
      transactionData: {
        user_id: params.userId,
        package_code: null,
        type: "generation",
        amount_tokens: -params.amount,
        amount_rub: null,
        balance_after: 0,
        generation_id: params.generationId,
        description: `Списание токенов за генерацию ${params.section}: ${params.modelName ?? params.modelCode}`,
        metadata: {
          section: params.section,
          modelCode: params.modelCode,
          modelName: params.modelName ?? null,
          prompt: params.prompt ?? null,
          ...extraMetadata
        }
      }
    });

    return mutation;
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "User not found") {
        return { ok: false as const, error: "Пользователь не найден." };
      }
      if (error.message === "Insufficient AI token balance.") {
        return { ok: false as const, error: "Недостаточно AI-токенов." };
      }
    }
    throw error;
  }
}

export async function spendAiTokensForChat(params: {
  prisma: PrismaClient;
  userId: string;
  amount: number;
  modelCode: string;
  modelName?: string | null;
  prompt?: string | null;
  metadata?: Prisma.InputJsonValue | Prisma.JsonNullValueInput;
}): Promise<AiTokenMutationSuccess | AiTokenMutationFailure> {
  if (params.amount <= 0) {
    return { ok: false as const, error: "Amount must be positive." };
  }

  const extraMetadata =
    params.metadata && typeof params.metadata === "object" && !Array.isArray(params.metadata)
      ? (params.metadata as Record<string, unknown>)
      : {};

  // Start this month's subscription tokens first, so they are spent before bought ones.
  await syncSubscriptionTokens(params.prisma, params.userId);

  try {
    const user = await params.prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true }
    });
    if (!user) {
      return { ok: false as const, error: "Пользователь не найден." };
    }

    const mutation = await runAiTokenMutationWithFallback({
      prisma: params.prisma,
      userId: params.userId,
      delta: -params.amount,
      transactionData: {
        user_id: params.userId,
        package_code: null,
        type: "chat",
        amount_tokens: -params.amount,
        amount_rub: null,
        balance_after: 0,
        description: `Списание токенов за чат ${params.modelName ?? params.modelCode}`,
        metadata: {
          section: "chat",
          modelCode: params.modelCode,
          modelName: params.modelName ?? null,
          prompt: params.prompt ?? null,
          ...extraMetadata
        }
      }
    });

    return mutation;
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "User not found") {
        return { ok: false as const, error: "Пользователь не найден." };
      }
      if (error.message === "Insufficient AI token balance.") {
        return { ok: false as const, error: "Недостаточно AI-токенов." };
      }
    }
    throw error;
  }
}

/**
 * Gives back the tokens of a generation that did not produce a result (a queued video that failed).
 * Refunds a generation at most once.
 */
export async function refundAiTokensForGeneration(params: {
  prisma: PrismaClient;
  userId: string;
  amount: number;
  generationId: string;
  modelCode: string;
  reason: string;
}): Promise<AiTokenMutationSuccess | AiTokenMutationFailure> {
  if (params.amount <= 0) {
    return { ok: false as const, error: "Amount must be positive." };
  }
  try {
    const existing = await params.prisma.$queryRaw<Array<{ id: string; balance_after: number }>>`
      SELECT "id", "balance_after"
      FROM "icecream"."ai_token_transactions"
      WHERE "generation_id" = ${params.generationId}::uuid AND "type" = 'generation_refund'
      LIMIT 1
    `;
    if (existing[0]) {
      return { ok: true, newBalance: toInteger(existing[0].balance_after), transactionId: existing[0].id };
    }
    return await runAiTokenMutationWithFallback({
      prisma: params.prisma,
      userId: params.userId,
      delta: params.amount,
      transactionData: {
        user_id: params.userId,
        package_code: null,
        type: "generation_refund",
        amount_tokens: params.amount,
        amount_rub: null,
        balance_after: 0,
        generation_id: params.generationId,
        description: `Возврат токенов: генерация не удалась (${params.modelCode})`,
        metadata: { modelCode: params.modelCode, reason: params.reason }
      }
    });
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Не удалось вернуть токены." };
  }
}

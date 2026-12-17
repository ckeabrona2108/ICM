import type { Prisma, PrismaClient } from "@prisma/client";

export type LegacyDb = PrismaClient | Prisma.TransactionClient;

/** A raw query against a table that is not there (SQLSTATE 42P01): the module behind it is not deployed. */
export function isRelationMissing(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes("42P01") || /relation "[^"]+" does not exist/iu.test(message);
}

/** Runs a read; a missing table yields `null` (= source unavailable), any other error is thrown. */
export async function optional<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (isRelationMissing(error)) return null;
    throw error;
  }
}

export function num(value: unknown): number {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number") return value;
  if (value && typeof value === "object" && "toNumber" in value && typeof (value as { toNumber: unknown }).toNumber === "function") {
    return (value as { toNumber: () => number }).toNumber();
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function asDate(value: unknown): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

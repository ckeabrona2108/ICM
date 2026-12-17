/**
 * Historical backfill: gives existing artists and partners the achievements their history already earned.
 * Dry run (default) reads only and reports what would be granted. Apply needs the migration and the
 * owner's explicit permission. Batched, throttled, resumable by cursor, idempotent (a second run adds
 * nothing), one grouped notification per owner.
 */
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

import { optional } from "./db";
import { syncOwner } from "./sync";
import type { OwnerType } from "./types";

export interface BackfillOptions {
  scope: "artists" | "partners" | "all" | "one";
  ownerType?: OwnerType;
  ownerId?: string;
  dryRun: boolean;
  batchSize: number;
  pauseMs: number;
  /** Start after this cursor ("ARTIST:<uuid>" or "PARTNER:<uuid>"). */
  after?: string | null;
  limit?: number;
  onProgress?: (line: string) => void;
}

export interface BackfillReport {
  dryRun: boolean;
  processed: number;
  failed: number;
  owners: Array<{ ownerType: OwnerType; ownerId: string; achievements: string[]; xp: number; levelAfter: number }>;
  byAchievement: Record<string, number>;
  unavailableMetrics: Record<string, number>;
  errors: Array<{ owner: string; message: string }>;
  cursor: string | null;
  xpTotal: number;
  levels: Record<string, number>;
}

async function listOwners(db: PrismaClient, ownerType: OwnerType, after: string | null, limit: number): Promise<string[]> {
  if (ownerType === "ARTIST") {
    const rows = await db.$queryRaw<Array<{ id: string }>>`
      SELECT id::text FROM icecream."user" WHERE (${after}::uuid IS NULL OR id > ${after}::uuid) ORDER BY id LIMIT ${limit}`;
    return rows.map((row) => row.id);
  }
  const rows = (await optional(() => db.$queryRaw<Array<{ id: string }>>`
    SELECT id::text FROM icecream.partner_accounts WHERE (${after}::uuid IS NULL OR id > ${after}::uuid) ORDER BY id LIMIT ${limit}`)) ?? [];
  return rows.map((row) => row.id);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const cursorSchema = /^(ARTIST|PARTNER):[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu;
const backfillOptions = z.object({
  scope: z.enum(["artists", "partners", "all", "one"]),
  ownerType: z.enum(["ARTIST", "PARTNER"]).optional(),
  ownerId: z.string().uuid().optional(),
  dryRun: z.boolean(),
  batchSize: z.number().int().min(1).max(500),
  pauseMs: z.number().int().min(0).max(60_000),
  after: z.string().regex(cursorSchema).nullish(),
  limit: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional()
}).refine(({ scope, ownerType, ownerId, after, limit }) => {
  if (scope === "one") return Boolean(ownerType && ownerId && !after && limit === undefined);
  if (ownerType || ownerId) return false;
  if (!after || scope === "all") return true;
  return after.toUpperCase().startsWith(scope === "artists" ? "ARTIST:" : "PARTNER:");
}, "Проверьте, что владелец, курсор и лимит соответствуют области пересчёта.");

export async function runBackfill(db: PrismaClient, options: BackfillOptions): Promise<BackfillReport> {
  backfillOptions.parse(options);
  const report: BackfillReport = { dryRun: options.dryRun, processed: 0, failed: 0, owners: [], byAchievement: {}, unavailableMetrics: {}, errors: [], cursor: options.after ?? null, xpTotal: 0, levels: {} };
  const log = options.onProgress ?? (() => undefined);

  const handle = async (ownerType: OwnerType, ownerId: string) => {
    try {
      const result = await syncOwner(db, ownerType, ownerId, { source: "backfill", dryRun: options.dryRun });
      report.processed += 1;
      if (!result) return;
      const granted = options.dryRun ? result.plan.unlocks.map((unlock) => unlock.achievementId) : result.inserted;
      const xp = result.plan.unlocks.filter((unlock) => granted.includes(unlock.achievementId)).reduce((sum, unlock) => sum + unlock.xp, 0);
      report.owners.push({ ownerType, ownerId, achievements: granted, xp, levelAfter: result.plan.levelAfter });
      report.xpTotal += xp;
      report.levels[result.plan.levelAfter] = (report.levels[result.plan.levelAfter] ?? 0) + 1;
      for (const id of granted) report.byAchievement[id] = (report.byAchievement[id] ?? 0) + 1;
      for (const metric of result.unavailable) report.unavailableMetrics[metric] = (report.unavailableMetrics[metric] ?? 0) + 1;
    } catch (error) {
      report.failed += 1;
      report.errors.push({ owner: `${ownerType}:${ownerId}`, message: error instanceof Error ? error.message.slice(0, 300) : String(error) });
    }
  };

  if (options.scope === "one") {
    if (!options.ownerType || !options.ownerId) throw new Error("ownerType and ownerId are required for one owner");
    await handle(options.ownerType, options.ownerId);
    return report;
  }

  const types: OwnerType[] = options.scope === "artists" ? ["ARTIST"] : options.scope === "partners" ? ["PARTNER"] : ["ARTIST", "PARTNER"];
  const [cursorType, cursorId] = (options.after ?? "").toUpperCase().split(":");
  let budget = options.limit ?? Number.POSITIVE_INFINITY;
  for (const ownerType of types) {
    if (cursorType && types.indexOf(ownerType) < types.indexOf(cursorType as OwnerType)) continue;
    let after: string | null = cursorType === ownerType ? cursorId || null : null;
    while (budget > 0) {
      const batch = await listOwners(db, ownerType, after, Math.min(options.batchSize, budget));
      if (!batch.length) break;
      for (const ownerId of batch) await handle(ownerType, ownerId);
      budget -= batch.length;
      after = batch[batch.length - 1];
      report.cursor = `${ownerType}:${after}`;
      log(`${ownerType}: ${report.processed} обработано, ${report.failed} ошибок, курсор ${report.cursor}`);
      // Keeps the database load low on production: one batch at a time with a pause.
      if (options.pauseMs > 0) await sleep(options.pauseMs);
    }
  }
  return report;
}

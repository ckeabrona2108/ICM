import type { LegacyDb } from "./db";
import { isLegacyEnabled } from "./sync";
import type { OwnerType } from "./types";

/**
 * Aggregation hook: when a statistics or finance import touches owners, their Legacy profile is marked
 * stale; the scheduled batch re-checks them within minutes. Cheap (one UPDATE), never throws.
 */
export async function markLegacyStale(db: LegacyDb, ownerType: OwnerType, ownerIds: string[]): Promise<void> {
  if (!isLegacyEnabled() || ownerIds.length === 0) return;
  try {
    await db.$executeRaw`
      UPDATE icecream.legacy_profiles SET last_synced_at = NULL
      WHERE owner_type = ${ownerType} AND owner_id = ANY(${ownerIds}::uuid[])`;
  } catch (error) {
    console.error("[legacy] mark stale failed", error);
  }
}

/**
 * Scheduled Legacy checks (anniversaries, finished weeks/months, growth streaks, tenure): every 15 minutes
 * the 25 owners whose last sync is oldest (over 20 hours) are re-synced. Light on the database, never a
 * full recompute of everyone at once. Off until LEGACY_ENABLED=1.
 */
import { prisma } from "@/lib/prisma";

import { optional } from "./db";
import { isLegacyEnabled, syncOwner } from "./sync";
import { deliverTelegramNotifications } from "./telegram";
import type { OwnerType } from "./types";

const EVERY_MS = 15 * 60 * 1000;
const BATCH = 25;
const STALE_HOURS = 20;

const globalForTimer = globalThis as unknown as { legacyTimer?: NodeJS.Timeout };
let running = false;

export async function runLegacyScheduledBatch(now = new Date()): Promise<{ synced: number; failed: number }> {
  const owners = (await optional(() => prisma.$queryRaw<Array<{ owner_type: OwnerType; owner_id: string }>>`
    SELECT owner_type, owner_id::text FROM icecream.legacy_profiles
    WHERE first_synced_at IS NOT NULL AND (last_synced_at IS NULL OR last_synced_at < ${new Date(now.getTime() - STALE_HOURS * 3_600_000)})
    ORDER BY last_synced_at NULLS FIRST LIMIT ${BATCH}`)) ?? [];
  let synced = 0;
  let failed = 0;
  for (const owner of owners) {
    try {
      await syncOwner(prisma, owner.owner_type, owner.owner_id, { source: "schedule", now });
      synced += 1;
    } catch (error) {
      failed += 1;
      console.error("[legacy] scheduled sync failed", { owner, error });
    }
  }
  // Visits, event hooks and historical backfills all use the same outbox.
  const pending = (await optional(() => prisma.$queryRaw<Array<{ owner_type: OwnerType; owner_id: string }>>`
    SELECT owner_type, owner_id::text FROM icecream.legacy_notifications
    WHERE telegram_state = 'pending'
    GROUP BY owner_type, owner_id
    ORDER BY MIN(created_at)
    LIMIT ${BATCH}`)) ?? [];
  for (const owner of pending) {
    try {
      await deliverTelegramNotifications(prisma, owner.owner_type, owner.owner_id);
    } catch (error) {
      failed += 1;
      console.error("[legacy] Telegram delivery failed", { owner, error });
    }
  }
  return { synced, failed };
}

export function startLegacyTimer(): void {
  if (!isLegacyEnabled() || globalForTimer.legacyTimer) return;
  globalForTimer.legacyTimer = setInterval(() => {
    if (running) return;
    running = true;
    runLegacyScheduledBatch()
      .then((result) => {
        if (result.synced || result.failed) console.info("[legacy] scheduled", result);
      })
      .catch((error) => console.error("[legacy] scheduled batch failed", error))
      .finally(() => {
        running = false;
      });
  }, EVERY_MS);
  globalForTimer.legacyTimer.unref?.();
}

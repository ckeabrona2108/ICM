/**
 * One owner's Legacy sync: collect facts → evaluate → plan → apply (one transaction, per-owner lock).
 * Used by event hooks, the page (throttled), the daily schedule and the historical backfill.
 */
import type { PrismaClient } from "@prisma/client";

import { effectiveCatalog, evaluateAll, type EffectiveDefinition } from "./engine";
import { buildArtistFacts, collectArtistRaw } from "./metrics-artist";
import { buildPartnerFacts, collectPartnerRaw } from "./metrics-partner";
import { planSync, type SyncPlan, type SyncSource } from "./planner";
import { buildArtistRecords, buildPartnerRecords, type CareerRecord } from "./records";
import { applyPlan, lockOwner, readOverrides, readOwnerState, readProfile } from "./store";
import type { AchievementState, Facts, OwnerType } from "./types";

export function isLegacyEnabled(): boolean {
  return process.env.LEGACY_ENABLED === "1";
}

export interface SyncResult {
  ownerType: OwnerType;
  ownerId: string;
  dryRun: boolean;
  plan: SyncPlan;
  inserted: string[];
  evaluation: Map<string, AchievementState>;
  definitions: EffectiveDefinition[];
  /** Metrics the sources could not provide. */
  unavailable: string[];
  records: CareerRecord[];
}

async function collect(db: PrismaClient, ownerType: OwnerType, ownerId: string, now: Date): Promise<{ facts: Facts; records: CareerRecord[] } | null> {
  if (ownerType === "ARTIST") {
    const raw = await collectArtistRaw(db, ownerId);
    if (!raw.user) return null;
    return { facts: buildArtistFacts(raw, now), records: buildArtistRecords(raw, now) };
  }
  const raw = await collectPartnerRaw(db, ownerId);
  if (!raw) return null;
  return { facts: buildPartnerFacts(raw, now), records: buildPartnerRecords(raw) };
}

function metricNames(definitions: EffectiveDefinition[]): string[] {
  const names = new Set<string>();
  const walk = (condition: EffectiveDefinition["condition"]) => {
    if (condition.kind === "metric") names.add(condition.metric);
    if (condition.kind === "all") condition.of.forEach(walk);
  };
  for (const definition of definitions) if (definition.active) walk(definition.condition);
  return [...names];
}

export async function syncOwner(
  db: PrismaClient,
  ownerType: OwnerType,
  ownerId: string,
  options: { source: SyncSource; dryRun?: boolean; now?: Date } = { source: "event" }
): Promise<SyncResult | null> {
  const now = options.now ?? new Date();
  const collected = await collect(db, ownerType, ownerId, now);
  if (!collected) return null;
  const definitions = effectiveCatalog(ownerType, await readOverrides(db));
  const metrics = Object.fromEntries([...collected.facts.entries()].map(([key, value]) => [key, value.value]));
  const unavailable = metricNames(definitions).filter((name) => !collected.facts.has(name));

  const run = async (state: Awaited<ReturnType<typeof readOwnerState>>) => {
    const evaluation = evaluateAll(definitions, collected.facts, state.unlocked);
    return { evaluation, plan: planSync({ state, definitions, evaluation, source: options.source, now }) };
  };

  if (options.dryRun) {
    const { evaluation, plan } = await run(await readOwnerState(db, ownerType, ownerId));
    return { ownerType, ownerId, dryRun: true, plan, inserted: [], evaluation, definitions, unavailable, records: collected.records };
  }

  return db.$transaction(async (tx) => {
    await lockOwner(tx, ownerType, ownerId);
    // Re-read under the lock: a concurrent sync may have just written.
    const state = await readOwnerState(tx, ownerType, ownerId);
    const { evaluation, plan } = await run(state);
    const { inserted } = await applyPlan(tx, { ownerType, ownerId, plan, source: options.source, now, metrics, records: collected.records });
    return { ownerType, ownerId, dryRun: false, plan, inserted, evaluation, definitions, unavailable, records: collected.records };
  }, { timeout: 30_000 });
}

const inFlight = new Map<string, Promise<unknown>>();

/** Fire-and-forget sync after an event; never throws into the caller. Coalesces bursts per owner. */
export function queueLegacySync(db: PrismaClient, ownerType: OwnerType, ownerId: string, source: SyncSource = "event"): void {
  if (!isLegacyEnabled()) return;
  const key = `${ownerType}:${ownerId}`;
  if (inFlight.has(key)) return;
  const task = syncOwner(db, ownerType, ownerId, { source })
    .then(async (result) => {
      if (result?.inserted.length) {
        const { deliverTelegramNotifications } = await import("./telegram");
        await deliverTelegramNotifications(db, ownerType, ownerId);
      }
    })
    .catch((error) => console.error("[legacy] sync failed", { ownerType, ownerId, error }))
    .finally(() => inFlight.delete(key));
  inFlight.set(key, task);
}

/** Sync if the last one is older than `maxAgeMs` (opening the page never recomputes every time). */
export async function ensureFresh(db: PrismaClient, ownerType: OwnerType, ownerId: string, maxAgeMs = 10 * 60_000): Promise<void> {
  const profile = await readProfile(db, ownerType, ownerId);
  if (profile?.lastSyncedAt && Date.now() - profile.lastSyncedAt.getTime() < maxAgeMs) return;
  await syncOwner(db, ownerType, ownerId, { source: profile?.firstSyncedAt ? "visit" : "backfill" });
}

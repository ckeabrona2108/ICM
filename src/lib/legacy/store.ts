/**
 * Legacy persistence (raw SQL on the tables of migration 20261215120000_legacy_core).
 * Every write of a sync happens in one transaction under a per-owner advisory lock; uniqueness is also
 * enforced by the database (unlock per owner+achievement, XP entry per idempotency key, level per owner).
 */
import { Prisma, type PrismaClient } from "@prisma/client";

import { getImprintThreshold } from "./imprint-threshold";
import { OWN_LABEL } from "./unlocks";
import { optional, type LegacyDb } from "./db";
import type { DefinitionOverride } from "./engine";
import { levelForXp } from "./levels";
import type { OwnerLegacyState, SyncPlan, SyncSource } from "./planner";
import type { OwnerType, Rarity } from "./types";

export interface LegacyPreferences {
  /** Owner-chosen featured achievements (max 5). */
  featured?: string[];
  /** Partner: achievements shown on the public showcase. */
  showcase?: string[];
  showFinance?: boolean;
  showStreams?: boolean;
  showGeography?: boolean;
  animations?: boolean;
  sounds?: boolean;
  telegram?: boolean;
  theme?: string;
}

export const DEFAULT_PREFERENCES: Required<Omit<LegacyPreferences, "featured" | "showcase" | "theme">> = {
  showFinance: false,
  showStreams: true,
  showGeography: true,
  animations: true,
  sounds: false,
  telegram: false
};

export interface ProfileRow {
  xpTotal: number;
  level: number;
  levelReachedAt: Date | null;
  preferences: LegacyPreferences;
  lastSeenAt: Date | null;
  lastSyncedAt: Date | null;
  firstSyncedAt: Date | null;
}

export interface UnlockRow {
  achievementId: string;
  xp: number;
  achievedAt: Date | null;
  discoveredAt: Date;
  source: string;
  grants: number;
  revokedAt: Date | null;
}

export async function readOverrides(db: LegacyDb): Promise<Map<string, DefinitionOverride>> {
  const rows = (await optional(() => db.$queryRaw<Array<{
    achievement_id: string; enabled: boolean | null; title: string | null; description: string | null;
    unlocked_description: string | null; rarity: string | null; xp: number | null; secret: boolean | null;
  }>>`SELECT achievement_id, enabled, title, description, unlocked_description, rarity, xp, secret FROM icecream.legacy_definition_overrides`)) ?? [];
  const overrides = new Map<string, DefinitionOverride>(rows.map((row) => [row.achievement_id, {
    enabled: row.enabled,
    title: row.title,
    description: row.description,
    unlockedDescription: row.unlocked_description,
    rarity: row.rarity as Rarity | null,
    xp: row.xp,
    secret: row.secret
  }]));
  const imprintThreshold = await getImprintThreshold(db);
  for (const id of Object.values(OWN_LABEL.achievementIds)) {
    overrides.set(id, { ...overrides.get(id), imprintThreshold });
  }
  return overrides;
}

export async function readProfile(db: LegacyDb, ownerType: OwnerType, ownerId: string): Promise<ProfileRow | null> {
  const [row] = (await optional(() => db.$queryRaw<Array<{
    xp_total: number; level: number; level_reached_at: Date | null; preferences: unknown;
    last_seen_at: Date | null; last_synced_at: Date | null; first_synced_at: Date | null;
  }>>`SELECT xp_total, level, level_reached_at, preferences, last_seen_at, last_synced_at, first_synced_at
      FROM icecream.legacy_profiles WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid`)) ?? [];
  if (!row) return null;
  return {
    xpTotal: row.xp_total,
    level: row.level,
    levelReachedAt: row.level_reached_at,
    preferences: (row.preferences ?? {}) as LegacyPreferences,
    lastSeenAt: row.last_seen_at,
    lastSyncedAt: row.last_synced_at,
    firstSyncedAt: row.first_synced_at
  };
}

export async function readUnlocks(db: LegacyDb, ownerType: OwnerType, ownerId: string): Promise<UnlockRow[]> {
  const rows = (await optional(() => db.$queryRaw<Array<{
    achievement_id: string; xp: number; achieved_at: Date | null; discovered_at: Date; source: string; grants: number; revoked_at: Date | null;
  }>>`SELECT achievement_id, xp, achieved_at, discovered_at, source, grants, revoked_at
      FROM icecream.legacy_unlocks WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid`)) ?? [];
  return rows.map((row) => ({
    achievementId: row.achievement_id,
    xp: row.xp,
    achievedAt: row.achieved_at,
    discoveredAt: row.discovered_at,
    source: row.source,
    grants: row.grants,
    revokedAt: row.revoked_at
  }));
}

export async function readOwnerState(db: LegacyDb, ownerType: OwnerType, ownerId: string): Promise<OwnerLegacyState> {
  const [profile, unlocks] = [await readProfile(db, ownerType, ownerId), await readUnlocks(db, ownerType, ownerId)];
  return {
    ownerType,
    ownerId,
    xpTotal: profile?.xpTotal ?? 0,
    unlocked: new Set(unlocks.filter((unlock) => !unlock.revokedAt).map((unlock) => unlock.achievementId)),
    revoked: new Set(unlocks.filter((unlock) => unlock.revokedAt).map((unlock) => unlock.achievementId)),
    grants: new Map(unlocks.map((unlock) => [unlock.achievementId, unlock.grants])),
    firstSync: !profile?.firstSyncedAt
  };
}

/** Serializes every Legacy write of one owner (two syncs of the same artist never interleave). */
export async function lockOwner(tx: Prisma.TransactionClient, ownerType: OwnerType, ownerId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`legacy:${ownerType}:${ownerId}`}))`;
}

async function ensureProfile(tx: Prisma.TransactionClient, ownerType: OwnerType, ownerId: string): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO icecream.legacy_profiles (owner_type, owner_id) VALUES (${ownerType}, ${ownerId}::uuid)
    ON CONFLICT (owner_type, owner_id) DO NOTHING`;
}

/** Recomputes the cached total from the journal: the journal is the truth. */
export async function refreshTotals(tx: Prisma.TransactionClient, ownerType: OwnerType, ownerId: string, now: Date): Promise<{ xp: number; level: number }> {
  const [sum] = await tx.$queryRaw<Array<{ xp: bigint | null }>>`
    SELECT COALESCE(SUM(delta), 0)::bigint AS xp FROM icecream.legacy_xp_ledger WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid`;
  const xp = Math.max(0, Number(sum?.xp ?? 0));
  const level = levelForXp(xp).level;
  await tx.$executeRaw`
    UPDATE icecream.legacy_profiles SET xp_total = ${xp}, level = ${level},
      level_reached_at = CASE WHEN level <> ${level} THEN ${now} ELSE level_reached_at END, updated_at = ${now}
    WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid`;
  return { xp, level };
}

export async function applyPlan(
  tx: Prisma.TransactionClient,
  params: { ownerType: OwnerType; ownerId: string; plan: SyncPlan; source: SyncSource; now: Date; metrics: Record<string, number>; records: unknown }
): Promise<{ inserted: string[] }> {
  const { ownerType, ownerId, plan, source, now } = params;
  await ensureProfile(tx, ownerType, ownerId);
  const inserted: string[] = [];
  for (const unlock of plan.unlocks) {
    // A re-grant after an admin revoke goes through the admin path; here only fresh rows are added.
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      INSERT INTO icecream.legacy_unlocks (owner_type, owner_id, achievement_id, rule_version, xp, achieved_at, discovered_at, source)
      VALUES (${ownerType}, ${ownerId}::uuid, ${unlock.achievementId}, ${unlock.ruleVersion}, ${unlock.xp}, ${unlock.achievedAt}, ${unlock.discoveredAt}, ${source})
      ON CONFLICT (owner_type, owner_id, achievement_id) DO NOTHING RETURNING id::text`;
    if (!rows[0]) continue;
    inserted.push(unlock.achievementId);
    if (unlock.xp !== 0) {
      await tx.$executeRaw`
        INSERT INTO icecream.legacy_xp_ledger (owner_type, owner_id, delta, reason, achievement_id, idempotency_key, created_at)
        VALUES (${ownerType}, ${ownerId}::uuid, ${unlock.xp}, 'unlock', ${unlock.achievementId}, ${unlock.idempotencyKey}, ${now})
        ON CONFLICT (idempotency_key) DO NOTHING`;
    }
  }
  const totals = await refreshTotals(tx, ownerType, ownerId, now);
  const historical = source === "backfill" || plan.notifications.some((item) => item.kind === "summary" && item.payload.historical === true);
  for (let level = 2; level <= totals.level; level += 1) {
    await tx.$executeRaw`
      INSERT INTO icecream.legacy_level_history (owner_type, owner_id, level, xp_at, reached_at, historical)
      VALUES (${ownerType}, ${ownerId}::uuid, ${level}, ${totals.xp}, ${now}, ${historical})
      ON CONFLICT (owner_type, owner_id, level) DO NOTHING`;
  }
  const insertedSet = new Set(inserted);
  for (const notification of plan.notifications) {
    // Only notify about what this transaction really added (a concurrent sync may have won the race).
    if (notification.kind === "unlock" && !insertedSet.has(String(notification.payload.achievementId))) continue;
    if (notification.kind === "summary" && inserted.length === 0) continue;
    const payload = notification.kind === "summary" ? { ...notification.payload, achievements: inserted } : notification.payload;
    await tx.$executeRaw`
      INSERT INTO icecream.legacy_notifications (owner_type, owner_id, kind, priority, payload, dedup_key, created_at)
      VALUES (${ownerType}, ${ownerId}::uuid, ${notification.kind}, ${notification.priority}, ${JSON.stringify(payload)}::jsonb, ${notification.dedupKey}, ${now})
      ON CONFLICT (dedup_key) DO NOTHING`;
  }
  await tx.$executeRaw`
    INSERT INTO icecream.legacy_progress (owner_type, owner_id, metrics, records, computed_at)
    VALUES (${ownerType}, ${ownerId}::uuid, ${JSON.stringify(params.metrics)}::jsonb, ${JSON.stringify(params.records ?? {})}::jsonb, ${now})
    ON CONFLICT (owner_type, owner_id) DO UPDATE SET metrics = EXCLUDED.metrics, records = EXCLUDED.records, computed_at = EXCLUDED.computed_at`;
  await tx.$executeRaw`
    UPDATE icecream.legacy_profiles SET last_synced_at = ${now}, first_synced_at = COALESCE(first_synced_at, ${now})
    WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid`;
  return { inserted };
}

export async function readProgress(db: LegacyDb, ownerType: OwnerType, ownerId: string): Promise<{ metrics: Record<string, number>; records: unknown; computedAt: Date } | null> {
  const [row] = (await optional(() => db.$queryRaw<Array<{ metrics: Record<string, number>; records: unknown; computed_at: Date }>>`
    SELECT metrics, records, computed_at FROM icecream.legacy_progress WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid`)) ?? [];
  return row ? { metrics: row.metrics ?? {}, records: row.records, computedAt: row.computed_at } : null;
}

/** Records a Legacy event once per dedup key. Returns true when it was new. */
export async function recordEvent(db: LegacyDb, params: { ownerType: OwnerType; ownerId: string; key: string; dedupKey: string; at?: Date }): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    INSERT INTO icecream.legacy_events (owner_type, owner_id, event_key, dedup_key, occurred_at)
    VALUES (${params.ownerType}, ${params.ownerId}::uuid, ${params.key}, ${params.dedupKey}, ${params.at ?? new Date()})
    ON CONFLICT (dedup_key) DO NOTHING RETURNING id::text`;
  return Boolean(rows[0]);
}

export async function writePreferences(db: LegacyDb, ownerType: OwnerType, ownerId: string, preferences: LegacyPreferences): Promise<void> {
  await db.$executeRaw`
    INSERT INTO icecream.legacy_profiles (owner_type, owner_id, preferences) VALUES (${ownerType}, ${ownerId}::uuid, ${JSON.stringify(preferences)}::jsonb)
    ON CONFLICT (owner_type, owner_id) DO UPDATE SET preferences = EXCLUDED.preferences, updated_at = now()`;
}

export interface NotificationRow {
  id: string;
  kind: "unlock" | "level" | "summary";
  priority: number;
  payload: Record<string, unknown>;
  createdAt: Date;
}

export async function readUnseenNotifications(db: LegacyDb, ownerType: OwnerType, ownerId: string): Promise<NotificationRow[]> {
  const rows = (await optional(() => db.$queryRaw<Array<{ id: string; kind: NotificationRow["kind"]; priority: number; payload: Record<string, unknown>; created_at: Date }>>`
    SELECT id::text, kind, priority, payload, created_at FROM icecream.legacy_notifications
    WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid AND seen_at IS NULL
    ORDER BY created_at, priority DESC LIMIT 20`)) ?? [];
  return rows.map((row) => ({ id: row.id, kind: row.kind, priority: row.priority, payload: row.payload, createdAt: row.created_at }));
}

export async function markNotificationsSeen(db: LegacyDb, ownerType: OwnerType, ownerId: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await db.$executeRaw`
    UPDATE icecream.legacy_notifications SET seen_at = now()
    WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid AND id = ANY(${ids}::uuid[]) AND seen_at IS NULL`;
}

export async function readLevelHistory(db: LegacyDb, ownerType: OwnerType, ownerId: string) {
  return (await optional(() => db.$queryRaw<Array<{ level: number; xp_at: number; reached_at: Date; historical: boolean }>>`
    SELECT level, xp_at, reached_at, historical FROM icecream.legacy_level_history
    WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid ORDER BY level`)) ?? [];
}

export async function readLedger(db: LegacyDb, ownerType: OwnerType, ownerId: string, limit = 100) {
  return db.$queryRaw<Array<{ id: string; delta: number; reason: string; achievement_id: string | null; admin_id: string | null; note: string | null; created_at: Date }>>`
    SELECT id::text, delta, reason, achievement_id, admin_id::text, note, created_at FROM icecream.legacy_xp_ledger
    WHERE owner_type = ${ownerType} AND owner_id = ${ownerId}::uuid ORDER BY created_at DESC LIMIT ${limit}`;
}

/** Share of eligible owners (those with a Legacy profile) who hold each achievement. */
export async function readUnlockStats(db: LegacyDb, ownerType: OwnerType): Promise<{ owners: number; counts: Map<string, number> }> {
  const [owners] = (await optional(() => db.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(*) AS count FROM icecream.legacy_profiles WHERE owner_type = ${ownerType} AND first_synced_at IS NOT NULL`)) ?? [];
  const rows = (await optional(() => db.$queryRaw<Array<{ achievement_id: string; count: bigint }>>`
    SELECT achievement_id, COUNT(*) AS count FROM icecream.legacy_unlocks WHERE owner_type = ${ownerType} AND revoked_at IS NULL GROUP BY achievement_id`)) ?? [];
  return { owners: Number(owners?.count ?? 0), counts: new Map(rows.map((row) => [row.achievement_id, Number(row.count)])) };
}

export type LegacyPrisma = PrismaClient;
export { Prisma };

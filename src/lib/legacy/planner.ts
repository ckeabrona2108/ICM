/**
 * Turns an evaluation into the writes of one sync. Pure: the store applies the plan in one transaction.
 * Idempotency lives in the keys: an unlock is unique per (owner, achievement), its XP entry has the key
 * `unlock:<owner>:<id>:<achievement>:<grant>` and a level row is unique per (owner, level).
 */
import type { EffectiveDefinition } from "./engine";
import { levelForXp, levelsCrossed } from "./levels";
import type { AchievementState, OwnerType } from "./types";

export type SyncSource = "event" | "backfill" | "schedule" | "admin" | "visit";

export interface OwnerLegacyState {
  ownerType: OwnerType;
  ownerId: string;
  xpTotal: number;
  /** Active unlocks. */
  unlocked: ReadonlySet<string>;
  /** Unlocks an admin revoked: never re-granted automatically (an admin re-grants by hand). */
  revoked: ReadonlySet<string>;
  /** How many times each achievement has been granted (0 = never) — part of the XP idempotency key. */
  grants: ReadonlyMap<string, number>;
  /** First sync ever: everything found now is history, shown as one summary. */
  firstSync: boolean;
}

export interface PlannedUnlock {
  achievementId: string;
  xp: number;
  ruleVersion: number;
  achievedAt: Date | null;
  discoveredAt: Date;
  idempotencyKey: string;
}

export interface PlannedNotification {
  kind: "unlock" | "level" | "summary";
  dedupKey: string;
  priority: number;
  payload: Record<string, unknown>;
}

export interface SyncPlan {
  unlocks: PlannedUnlock[];
  xpBefore: number;
  xpAfter: number;
  levelBefore: number;
  levelAfter: number;
  levels: Array<{ level: number; reachedAt: Date; xpAt: number }>;
  notifications: PlannedNotification[];
}

/** More new unlocks than this in one sync are grouped into one summary instead of separate ceremonies. */
export const GROUP_THRESHOLD = 3;

export function planSync(params: {
  state: OwnerLegacyState;
  definitions: readonly EffectiveDefinition[];
  evaluation: ReadonlyMap<string, AchievementState>;
  source: SyncSource;
  now: Date;
}): SyncPlan {
  const { state, definitions, evaluation, source, now } = params;
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));
  const unlocks: PlannedUnlock[] = [];

  for (const [id, result] of evaluation) {
    const definition = byId.get(id);
    if (!definition?.active || !result.met) continue;
    if (state.unlocked.has(id) || state.revoked.has(id)) continue;
    const grant = (state.grants.get(id) ?? 0) + 1;
    unlocks.push({
      achievementId: id,
      xp: definition.xp,
      ruleVersion: definition.ruleVersion,
      // A date in the future would be a data error: never trust it.
      achievedAt: result.achievedAt && result.achievedAt.getTime() <= now.getTime() ? result.achievedAt : null,
      discoveredAt: now,
      idempotencyKey: `unlock:${state.ownerType}:${state.ownerId}:${id}:${grant}`
    });
  }
  unlocks.sort((a, b) => (byId.get(a.achievementId)!.order - byId.get(b.achievementId)!.order));

  const xpBefore = state.xpTotal;
  const xpAfter = xpBefore + unlocks.reduce((sum, unlock) => sum + unlock.xp, 0);
  const crossed = levelsCrossed(xpBefore, xpAfter);
  const levels = crossed.map((level) => ({ level: level.level, reachedAt: now, xpAt: xpAfter }));

  const grouped = state.firstSync || source === "backfill" || unlocks.length > GROUP_THRESHOLD;
  const notifications: PlannedNotification[] = [];
  if (unlocks.length > 0 && grouped) {
    notifications.push({
      kind: "summary",
      dedupKey: `summary:${state.ownerType}:${state.ownerId}:${unlocks.map((unlock) => unlock.achievementId).join(",")}`,
      priority: 2,
      payload: {
        historical: state.firstSync || source === "backfill",
        achievements: unlocks.map((unlock) => unlock.achievementId),
        xp: xpAfter - xpBefore,
        levelBefore: levelForXp(xpBefore).level,
        levelAfter: levelForXp(xpAfter).level
      }
    });
  } else {
    for (const unlock of unlocks) {
      const definition = byId.get(unlock.achievementId)!;
      notifications.push({
        kind: "unlock",
        dedupKey: unlock.idempotencyKey,
        priority: definition.notifyPriority,
        payload: { achievementId: unlock.achievementId, xp: unlock.xp }
      });
    }
    for (const level of levels) {
      notifications.push({
        kind: "level",
        dedupKey: `level:${state.ownerType}:${state.ownerId}:${level.level}`,
        priority: 2,
        payload: { level: level.level }
      });
    }
  }

  return {
    unlocks,
    xpBefore,
    xpAfter,
    levelBefore: levelForXp(xpBefore).level,
    levelAfter: levelForXp(xpAfter).level,
    levels,
    notifications
  };
}

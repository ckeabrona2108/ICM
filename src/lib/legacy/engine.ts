/**
 * Achievement engine: evaluates catalog conditions against facts. Pure and synchronous.
 * Conditions are data; every `kind` maps to one handler in a fixed registry. No code from the database.
 */
import { OWN_LABEL, ownLabelDescription } from "./unlocks";
import { achievementsFor } from "./catalog";
import { isDefinitionLive } from "./modules";
import { RARITY_STYLES } from "./rarity";
import { RARITIES } from "./types";
import type { AchievementDefinition, AchievementState, Condition, Facts, OwnerType, Rarity } from "./types";

export interface EvaluationContext {
  facts: Facts;
  /** Achievements already unlocked (and not revoked) — used by collection conditions. */
  unlocked: ReadonlySet<string>;
  /** The definition being evaluated: a collection never counts itself. */
  selfId: string;
  owner: OwnerType;
  /** Ids that can count towards a collection (live, enabled, same owner). */
  countable: ReadonlySet<string>;
}

interface ConditionResult {
  progress: number;
  current: number | null;
  target: number | null;
  met: boolean;
  achievedAt: Date | null;
  unknown: boolean;
}

type Handler = (condition: Condition, context: EvaluationContext) => ConditionResult;

const clamp = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0);

const HANDLERS: Record<Condition["kind"], Handler> = {
  metric(condition, context) {
    if (condition.kind !== "metric") throw new Error("handler mismatch");
    const fact = context.facts.get(condition.metric);
    if (!fact || !Number.isFinite(fact.value)) {
      return { progress: 0, current: null, target: condition.target, met: false, achievedAt: null, unknown: true };
    }
    const met = fact.value >= condition.target;
    return {
      progress: clamp(condition.target > 0 ? fact.value / condition.target : met ? 1 : 0),
      current: fact.value,
      target: condition.target,
      met,
      achievedAt: met ? fact.reachedAt?.(condition.target) ?? null : null,
      unknown: false
    };
  },
  all(condition, context) {
    if (condition.kind !== "all") throw new Error("handler mismatch");
    const parts = condition.of.map((part) => evaluateCondition(part, context));
    const met = parts.every((part) => part.met);
    const unknown = parts.some((part) => part.unknown);
    const weakest = parts.reduce((low, part) => (part.progress < low.progress ? part : low), parts[0]);
    // The real date is the last of the parts' dates; unknown if any part has no date.
    const dates = parts.map((part) => part.achievedAt);
    const achievedAt = met && dates.every(Boolean) ? new Date(Math.max(...dates.map((date) => date!.getTime()))) : null;
    return { progress: weakest.progress, current: weakest.current, target: weakest.target, met, achievedAt, unknown };
  },
  collection(condition, context) {
    if (condition.kind !== "collection") throw new Error("handler mismatch");
    let count = 0;
    for (const id of context.unlocked) if (id !== context.selfId && context.countable.has(id)) count += 1;
    const met = count >= condition.count;
    return { progress: clamp(count / condition.count), current: count, target: condition.count, met, achievedAt: null, unknown: false };
  }
};

export function evaluateCondition(condition: Condition, context: EvaluationContext): ConditionResult {
  const handler = HANDLERS[condition.kind];
  if (!handler) throw new Error(`Unknown condition kind: ${(condition as { kind: string }).kind}`);
  return handler(condition, context);
}

/** Admin edits to a definition. XP/rarity edits apply to future unlocks only (the ledger keeps the past). */
export interface DefinitionOverride {
  imprintThreshold?: number;
  enabled?: boolean | null;
  title?: string | null;
  description?: string | null;
  unlockedDescription?: string | null;
  rarity?: Rarity | null;
  xp?: number | null;
  secret?: boolean | null;
}

export interface EffectiveDefinition extends AchievementDefinition {
  /** Module live and not switched off by an admin. */
  active: boolean;
  /** Module not live: the achievement waits for its module. */
  awaitingModule: boolean;
  disabledByAdmin: boolean;
}

export function applyOverrides(
  definitions: readonly AchievementDefinition[],
  overrides: ReadonlyMap<string, DefinitionOverride>
): EffectiveDefinition[] {
  return definitions.map((definition) => {
    const override = overrides.get(definition.id) ?? {};
    const threshold = override.imprintThreshold;
    const customTarget = definition.id === OWN_LABEL.achievementIds[definition.owner]
      && typeof threshold === "number" && Number.isSafeInteger(threshold) && threshold > 0 ? threshold : null;
    const live = isDefinitionLive(definition);
    const disabledByAdmin = override.enabled === false;
    const rarity = override.rarity && (RARITIES as readonly string[]).includes(override.rarity) ? override.rarity : definition.rarity;
    const xp = typeof override.xp === "number" && Number.isInteger(override.xp) && override.xp >= 0 ? override.xp : definition.xp;
    return {
      ...definition,
      title: override.title?.trim() || definition.title,
      condition: customTarget && definition.condition.kind === "metric" ? { ...definition.condition, target: customTarget } : definition.condition,
      description: override.description?.trim() || (customTarget ? ownLabelDescription(customTarget) : definition.description),
      unlockedDescription: override.unlockedDescription?.trim() || definition.unlockedDescription,
      rarity,
      xp,
      secret: typeof override.secret === "boolean" ? override.secret : definition.secret,
      notifyPriority: RARITY_STYLES[rarity].notifyPriority,
      active: live && !disabledByAdmin,
      awaitingModule: !live,
      disabledByAdmin
    };
  });
}

export function effectiveCatalog(owner: OwnerType, overrides: ReadonlyMap<string, DefinitionOverride> = new Map()) {
  return applyOverrides(achievementsFor(owner), overrides);
}

/**
 * Evaluates every active definition. Collections are evaluated after the rest so that unlocks found in
 * this same pass count towards them (A115 counts 100 others, P060 counts 55 others — never itself).
 */
export function evaluateAll(
  definitions: readonly EffectiveDefinition[],
  facts: Facts,
  alreadyUnlocked: ReadonlySet<string>
): Map<string, AchievementState> {
  const owner = definitions[0]?.owner ?? "ARTIST";
  const active = definitions.filter((definition) => definition.active);
  const countable = new Set(active.map((definition) => definition.id));
  const unlocked = new Set(alreadyUnlocked);
  const states = new Map<string, AchievementState>();

  const run = (definition: EffectiveDefinition) => {
    const result = evaluateCondition(definition.condition, { facts, unlocked, selfId: definition.id, owner, countable });
    states.set(definition.id, { id: definition.id, ...result });
    if (result.met) unlocked.add(definition.id);
  };

  for (const definition of active) if (definition.condition.kind !== "collection") run(definition);
  for (const definition of active) if (definition.condition.kind === "collection") run(definition);
  return states;
}

/**
 * Builds what the interface sees. Pure. Secret conditions never leave the server before unlock;
 * private (financial) values are only in the owner's own view.
 */
import { CATEGORY_LABELS } from "./catalog";
import { collectionsFor } from "./collections";
import { evaluateAll, type EffectiveDefinition } from "./engine";
import { CAREER_LEVELS, levelProgress, type LevelProgress } from "./levels";
import { RARITY_STYLES, rarityRank } from "./rarity";
import type { CareerRecord } from "./records";
import { passportThemesFor, rewardsFor } from "./rewards";
import { DEFAULT_PREFERENCES, type LegacyPreferences, type UnlockRow } from "./store";
import type { Facts, OwnerType, Rarity } from "./types";

export type AchievementStatus = "unlocked" | "in_progress" | "locked" | "secret" | "unavailable";

export interface AchievementCard {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  categoryLabel: string;
  rarity: Rarity;
  rarityLabel: string;
  xp: number;
  icon: string;
  status: AchievementStatus;
  progress: number;
  current: number | null;
  target: number | null;
  unit: string;
  secret: boolean;
  private: boolean;
  /** ISO; real date of the event when known. */
  achievedAt: string | null;
  /** ISO; when Legacy found it (shown when the real date is unknown). */
  discoveredAt: string | null;
  /** % of owners holding it; null when the sample is too small. */
  holdersPercent: number | null;
}

export interface LegacyView {
  ownerType: OwnerType;
  level: LevelProgress;
  levelReachedAt: string | null;
  unlockedCount: number;
  totalCount: number;
  achievements: AchievementCard[];
  recent: AchievementCard[];
  near: AchievementCard[];
  rarest: AchievementCard | null;
  featured: AchievementCard[];
  collections: Array<{ key: string; title: string; description: string; cover: string; items: string[]; earnedXp: number; totalXp: number; unlocked: number; total: number; percent: number; complete: boolean; frame: string }>;
  rewards: Array<{ key: string; level: number; title: string; description: string; kind: string; available: boolean; unlocked: boolean }>;
  nextReward: { level: number; title: string } | null;
  records: CareerRecord[];
  history: Array<{ at: string; dateKnown: boolean; kind: "achievement" | "level"; title: string; detail: string; rarity?: Rarity; icon?: string }>;
  preferences: Required<Omit<LegacyPreferences, "featured" | "showcase" | "theme">> & { featured: string[]; showcase: string[]; theme: string };
  computedAt: string | null;
}

export const MIN_SAMPLE_FOR_RARITY = 20;

export function factsFromCache(metrics: Record<string, number> | null | undefined): Facts {
  const facts: Facts = new Map();
  for (const [key, value] of Object.entries(metrics ?? {})) if (typeof value === "number" && Number.isFinite(value)) facts.set(key, { value });
  return facts;
}

export function buildView(params: {
  ownerType: OwnerType;
  definitions: EffectiveDefinition[];
  unlocks: UnlockRow[];
  metrics: Record<string, number> | null;
  computedAt: Date | null;
  xpTotal: number;
  levelReachedAt: Date | null;
  preferences: LegacyPreferences;
  levelHistory: Array<{ level: number; reached_at: Date; historical: boolean }>;
  stats: { owners: number; counts: Map<string, number> } | null;
  records: CareerRecord[];
  materialRewardsEnabled: ReadonlySet<string>;
}): LegacyView {
  const { ownerType, definitions } = params;
  const level = levelProgress(params.xpTotal, ownerType);
  const theme = params.preferences.theme ?? "classic";
  const preferences = {
    ...DEFAULT_PREFERENCES,
    ...params.preferences,
    featured: params.preferences.featured ?? [],
    showcase: params.preferences.showcase ?? [],
    theme: passportThemesFor(ownerType, level.level).includes(theme) ? theme : "classic"
  };
  const active = params.unlocks.filter((unlock) => !unlock.revokedAt);
  const unlockById = new Map(active.map((unlock) => [unlock.achievementId, unlock]));
  const evaluation = evaluateAll(definitions, factsFromCache(params.metrics), new Set(unlockById.keys()));
  const holders = (id: string) =>
    params.stats && params.stats.owners >= MIN_SAMPLE_FOR_RARITY ? Math.round(((params.stats.counts.get(id) ?? 0) / params.stats.owners) * 1000) / 10 : null;

  const cards: AchievementCard[] = [];
  for (const definition of [...definitions].sort((a, b) => a.order - b.order)) {
    const unlock = unlockById.get(definition.id);
    // Waiting for a module or switched off: hidden from the collection unless already earned.
    if (!definition.active && !unlock) continue;
    const state = evaluation.get(definition.id);
    const hiddenSecret = definition.secret && !unlock;
    let status: AchievementStatus = unlock ? "unlocked" : hiddenSecret ? "secret" : !definition.active ? "unavailable" : state?.unknown ? "unavailable" : (state?.progress ?? 0) > 0 ? "in_progress" : "locked";
    if (unlock && !definition.active) status = "unlocked";
    cards.push({
      id: definition.id,
      slug: hiddenSecret ? "secret" : definition.slug,
      title: hiddenSecret ? "Секретное достижение" : definition.title,
      description: hiddenSecret ? definition.secretHint ?? "Условие откроется после получения." : unlock ? definition.unlockedDescription : definition.description,
      category: definition.category,
      categoryLabel: CATEGORY_LABELS[definition.category] ?? definition.category,
      rarity: definition.rarity,
      rarityLabel: RARITY_STYLES[definition.rarity].label,
      xp: unlock ? unlock.xp : definition.xp,
      icon: hiddenSecret ? "secret" : definition.icon,
      status,
      progress: unlock ? 1 : hiddenSecret ? 0 : state?.progress ?? 0,
      current: hiddenSecret ? null : state?.current ?? null,
      target: hiddenSecret ? null : state?.target ?? null,
      unit: hiddenSecret ? "" : definition.unit,
      secret: definition.secret,
      private: definition.private,
      achievedAt: unlock?.achievedAt?.toISOString() ?? null,
      discoveredAt: unlock?.discoveredAt.toISOString() ?? null,
      holdersPercent: hiddenSecret ? null : holders(definition.id)
    });
  }

  const unlocked = cards.filter((card) => card.status === "unlocked");
  const byWhen = (card: AchievementCard) => new Date(card.achievedAt ?? card.discoveredAt ?? 0).getTime();
  const recent = [...unlocked].sort((a, b) => new Date(b.discoveredAt ?? 0).getTime() - new Date(a.discoveredAt ?? 0).getTime() || byWhen(b) - byWhen(a)).slice(0, 6);
  // "Almost there": measurable, not secret, not finished, not financial if finances are hidden.
  const near = cards
    .filter((card) => card.status === "in_progress" && card.target !== null && card.target > 1 && card.progress < 1)
    .filter((card) => !(card.private && !preferences.showFinance))
    .sort((a, b) => b.progress - a.progress)
    .slice(0, 5);
  const rarest = [...unlocked].sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || (a.holdersPercent ?? 100) - (b.holdersPercent ?? 100) || b.xp - a.xp)[0] ?? null;
  const featuredIds = preferences.featured.filter((id) => unlockById.has(id)).slice(0, 5);
  const featured = featuredIds.length
    ? featuredIds.map((id) => unlocked.find((card) => card.id === id)!).filter(Boolean)
    : [...unlocked].sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || b.xp - a.xp).filter((card) => !card.private).slice(0, 5);

  const xpById = new Map(cards.map((card) => [card.id, card.xp]));
  const collections = collectionsFor(ownerType).map((collection) => {
    const items = collection.items.filter((id) => xpById.has(id));
    const got = items.filter((id) => unlockById.has(id)).length;
    return {
      key: collection.key,
      title: collection.title,
      description: collection.description,
      cover: collection.cover,
      items,
      earnedXp: items.reduce((sum, id) => sum + (unlockById.get(id)?.xp ?? 0), 0),
      totalXp: items.reduce((sum, id) => sum + (xpById.get(id) ?? 0), 0),
      unlocked: got,
      total: items.length,
      percent: items.length ? Math.round((got / items.length) * 100) : 0,
      complete: items.length > 0 && got === items.length,
      frame: collection.frame
    };
  }).filter((collection) => collection.total > 0);

  const rewards = rewardsFor(ownerType).map((reward) => ({
    key: reward.key,
    level: reward.level,
    title: reward.title,
    description: reward.description,
    kind: reward.kind,
    available: reward.kind === "cosmetic" ? reward.enabledByDefault : params.materialRewardsEnabled.has(reward.key),
    unlocked: level.level >= reward.level
  }));
  const next = rewards.find((reward) => !reward.unlocked && reward.available) ?? null;

  const definitionById = new Map(definitions.map((definition) => [definition.id, definition]));
  const history: LegacyView["history"] = [];
  for (const unlock of active) {
    const definition = definitionById.get(unlock.achievementId);
    if (!definition) continue;
    const milestone = rarityRank(definition.rarity) >= 2 || ["A001", "A006", "A019", "A020", "A021", "A054", "A086", "A066", "A067", "P001", "P002", "P003", "P010", "P011", "P023", "P031"].includes(definition.id);
    if (!milestone) continue;
    history.push({
      at: (unlock.achievedAt ?? unlock.discoveredAt).toISOString(),
      dateKnown: Boolean(unlock.achievedAt),
      kind: "achievement",
      title: definition.title,
      detail: definition.unlockedDescription,
      rarity: definition.rarity,
      icon: definition.icon
    });
  }
  for (const entry of params.levelHistory) {
    history.push({
      at: entry.reached_at.toISOString(),
      dateKnown: !entry.historical,
      kind: "level",
      title: `Уровень ${entry.level}`,
      detail: `Новый карьерный ранг: ${levelProgress(levelThreshold(entry.level), ownerType).title}`
    });
  }
  history.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  return {
    ownerType,
    level,
    levelReachedAt: params.levelReachedAt?.toISOString() ?? null,
    unlockedCount: unlocked.length,
    totalCount: cards.length,
    achievements: cards,
    recent,
    near,
    rarest,
    featured,
    collections,
    rewards,
    nextReward: next ? { level: next.level, title: next.title } : null,
    records: params.records,
    history,
    preferences,
    computedAt: params.computedAt?.toISOString() ?? null
  };
}

function levelThreshold(level: number): number {
  return CAREER_LEVELS.find((item) => item.level === level)?.xp ?? 0;
}

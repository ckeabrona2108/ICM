/**
 * ICECREAMMUSIC LEGACY — shared types. Pure: no database, no React.
 */

export const OWNER_TYPES = ["ARTIST", "PARTNER"] as const;
export type OwnerType = (typeof OWNER_TYPES)[number];

export const RARITIES = ["COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY", "MYTHIC"] as const;
export type Rarity = (typeof RARITIES)[number];

/** The twelve kinds of conditions the brief lists. A label for docs and the admin; evaluation goes by `kind`. */
export const CONDITION_TYPES = [
  "single_event",
  "cumulative",
  "unique_count",
  "threshold",
  "period_result",
  "growth",
  "sequence",
  "comeback",
  "duration",
  "combined",
  "secret_event",
  "collection"
] as const;
export type ConditionType = (typeof CONDITION_TYPES)[number];

/**
 * A condition is data, never code: the engine looks its `kind` up in a fixed registry of handlers.
 * - metric: the owner's metric `metric` is at least `target`.
 * - all: every nested condition holds (progress = the weakest one).
 * - collection: at least `count` other unlocked achievements of the same owner type.
 */
export type Condition =
  | { kind: "metric"; type: ConditionType; metric: string; target: number }
  | { kind: "all"; type: "combined"; of: Condition[] }
  | { kind: "collection"; type: "collection"; count: number };

/** Modules an achievement depends on. One that is not live hides the achievement. */
export type LegacyModule =
  | "core"
  | "releases"
  | "analytics"
  | "analytics_tracks"
  | "geography"
  | "finance"
  | "payouts"
  | "smart_links"
  | "telegram"
  | "pitching"
  | "playlists"
  | "platform_links"
  | "release_check_events"
  | "lyrics"
  | "partner_projects"
  | "partner_accounts"
  | "partner_connect"
  | "partner_showcases"
  | "partner_requests"
  | "partner_studio"
  | "referrals"
  | "presence_tracking"
  | "easter_egg"
  // Not built yet: achievements stay in the catalog, switched off.
  | "snippets_saved"
  | "ai_reports"
  | "glaze_activations"
  | "editorial_playlists"
  | "promo_campaigns"
  | "collab_credits"
  | "collab_countries"
  | "user_timezone"
  | "registration_date"
  | "partner_reviews"
  | "partner_schedule";

export interface AchievementDefinition {
  /** Stable forever: A001–A120, P001–P060, then A121…/P061… */
  id: string;
  slug: string;
  owner: OwnerType;
  category: string;
  title: string;
  titleEn?: string;
  description: string;
  unlockedDescription: string;
  rarity: Rarity;
  xp: number;
  /** Key of the emblem in the icon manifest. */
  icon: string;
  /** Short art direction for the emblem. */
  art: string;
  condition: Condition;
  /** Unit shown next to progress ("релизов", "прослушиваний"); empty when progress is yes/no. */
  unit: string;
  secret: boolean;
  /** Private by default (financial): never shown to anyone else, hidden from "almost there" if the owner hides finances. */
  private: boolean;
  modules: LegacyModule[];
  /** Bumped when the rule changes meaning; unlocks remember the version they were earned under. */
  ruleVersion: number;
  order: number;
  /** 0 quiet toast … 3 full-screen ceremony. Derived from rarity unless set. */
  notifyPriority: number;
  createdAt: string;
  /** Neutral text shown instead of a secret achievement's condition. */
  secretHint?: string;
}

/** A metric value the collectors found. `null` value = the source is not available (never shown as 0). */
export interface MetricValue {
  value: number;
  /** Date the value first reached `target`, when the source has dates. */
  reachedAt?: (target: number) => Date | null;
}

export type Facts = Map<string, MetricValue>;

export interface AchievementState {
  id: string;
  /** 0..1 */
  progress: number;
  current: number | null;
  target: number | null;
  met: boolean;
  /** Real date the condition was met, when known. */
  achievedAt: Date | null;
  /** The facts lack the metric: the achievement cannot be judged now. */
  unknown: boolean;
}

export interface CareerLevel {
  level: number;
  xp: number;
  artistTitle: string;
  partnerTitle: string;
}

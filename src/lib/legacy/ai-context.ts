import type { LegacyView } from "./view";

/** Opt-in career context for an existing analysis flow. Contains only verified, non-financial milestones. */
export function careerContextForAnalysis(view: LegacyView) {
  return {
    ownerType: view.ownerType,
    rank: view.level.title,
    level: view.level.level,
    recent: view.recent
      .filter((card) => card.status === "unlocked" && !card.private && !card.secret)
      .slice(0, 5)
      .map(({ id, title, achievedAt }) => ({ id, title, achievedAt })),
    next: view.near
      .filter((card) => !card.private && !card.secret && view.preferences.showStreams && view.preferences.showGeography)
      .slice(0, 3)
      .map(({ id, title, current, target, unit }) => ({ id, title, current, target, unit }))
  };
}

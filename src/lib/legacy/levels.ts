import type { CareerLevel, OwnerType } from "./types";

export const CAREER_LEVELS: readonly CareerLevel[] = [
  { level: 1, xp: 0, artistTitle: "Новичок", partnerTitle: "Новый партнёр" },
  { level: 2, xp: 250, artistTitle: "Дебютант", partnerTitle: "Специалист" },
  { level: 3, xp: 750, artistTitle: "Молодой талант", partnerTitle: "Профессионал" },
  { level: 4, xp: 1500, artistTitle: "Независимый артист", partnerTitle: "Эксперт" },
  { level: 5, xp: 3000, artistTitle: "Восходящая звезда", partnerTitle: "Мастер" },
  { level: 6, xp: 5000, artistTitle: "Hitmaker", partnerTitle: "Studio Pro" },
  { level: 7, xp: 8000, artistTitle: "Профессионал", partnerTitle: "Business Pro" },
  { level: 8, xp: 12000, artistTitle: "Золотой артист", partnerTitle: "Gold Partner" },
  { level: 9, xp: 20000, artistTitle: "Платиновый артист", partnerTitle: "Platinum Partner" },
  { level: 10, xp: 35000, artistTitle: "Icon", partnerTitle: "Elite Partner" },
  { level: 11, xp: 60000, artistTitle: "Легенда", partnerTitle: "Legendary Partner" },
  { level: 12, xp: 100000, artistTitle: "ICECREAM LEGACY", partnerTitle: "ICECREAM BLACK" }
];

export const MAX_LEVEL = CAREER_LEVELS.length;

export function levelForXp(xp: number): CareerLevel {
  let current = CAREER_LEVELS[0];
  for (const level of CAREER_LEVELS) if (xp >= level.xp) current = level;
  return current;
}

export function levelTitle(level: CareerLevel, owner: OwnerType): string {
  return owner === "ARTIST" ? level.artistTitle : level.partnerTitle;
}

export interface LevelProgress {
  level: number;
  title: string;
  xp: number;
  /** XP of the current level's threshold. */
  floor: number;
  /** Next level threshold; null at the top level (XP keeps growing). */
  next: number | null;
  nextTitle: string | null;
  remaining: number | null;
  /** 0..1 within the current level; 1 at the top. */
  progress: number;
}

export function levelProgress(xp: number, owner: OwnerType): LevelProgress {
  const safeXp = Math.max(0, Math.floor(xp));
  const current = levelForXp(safeXp);
  const next = CAREER_LEVELS.find((level) => level.level === current.level + 1) ?? null;
  return {
    level: current.level,
    title: levelTitle(current, owner),
    xp: safeXp,
    floor: current.xp,
    next: next?.xp ?? null,
    nextTitle: next ? levelTitle(next, owner) : null,
    remaining: next ? next.xp - safeXp : null,
    progress: next ? (safeXp - current.xp) / (next.xp - current.xp) : 1
  };
}

/** Levels crossed going from `before` to `after` XP, in order. */
export function levelsCrossed(before: number, after: number): CareerLevel[] {
  return CAREER_LEVELS.filter((level) => level.level > 1 && level.xp > before && level.xp <= after);
}

import type { Rarity } from "./types";

export interface RarityStyle {
  label: string;
  xpMin: number;
  xpMax: number;
  /** Gradient stops of the frame, light → dark. */
  colors: [string, string, string];
  glow: string;
  /** 0..5: how much ornament the frame carries. */
  detail: number;
  notifyPriority: number;
}

export const RARITY_STYLES: Record<Rarity, RarityStyle> = {
  COMMON: { label: "Обычное", xpMin: 0, xpMax: 50, colors: ["#f1f3f7", "#aab1be", "#5d6574"], glow: "#c9d0dc", detail: 0, notifyPriority: 0 },
  UNCOMMON: { label: "Необычное", xpMin: 75, xpMax: 150, colors: ["#b8f5d6", "#2fbf7f", "#0d6b45"], glow: "#3ee39a", detail: 1, notifyPriority: 1 },
  RARE: { label: "Редкое", xpMin: 200, xpMax: 300, colors: ["#bfe0ff", "#3d8bff", "#173f9c"], glow: "#57a2ff", detail: 2, notifyPriority: 1 },
  EPIC: { label: "Эпическое", xpMin: 400, xpMax: 750, colors: ["#e7c8ff", "#9b4dff", "#4a1696"], glow: "#b36bff", detail: 3, notifyPriority: 2 },
  LEGENDARY: { label: "Легендарное", xpMin: 1000, xpMax: 2500, colors: ["#fff3c2", "#f3b52c", "#8a5a06"], glow: "#ffc94a", detail: 4, notifyPriority: 3 },
  MYTHIC: { label: "Мифическое", xpMin: 5000, xpMax: 10000, colors: ["#ffd6e8", "#ff3d6e", "#ffb43b"], glow: "#ff5c8a", detail: 5, notifyPriority: 3 }
};

/** Rarity is fixed in the catalog. This maps the brief's XP bands to it (0 XP cosmetic rewards are COMMON). */
export function rarityForXp(xp: number): Rarity {
  if (xp >= 5000) return "MYTHIC";
  if (xp >= 1000) return "LEGENDARY";
  if (xp >= 400) return "EPIC";
  if (xp >= 200) return "RARE";
  if (xp >= 75) return "UNCOMMON";
  return "COMMON";
}

export function rarityRank(rarity: Rarity): number {
  return ["COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY", "MYTHIC"].indexOf(rarity);
}

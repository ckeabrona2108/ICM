import type { OwnerType } from "./types";

/**
 * Level rewards. Cosmetic ones open by themselves when built. Anything with money value (promo codes,
 * free releases, AI credits, quotas, GLAZE offers) is "material": off by default and never applied
 * automatically — an admin decides availability, amount and terms, and grants it by hand. Tariffs,
 * wallets and partner terms are never changed by Legacy. XP is not a currency.
 */
export type RewardKind = "cosmetic" | "material";

export interface RewardDefinition {
  key: string;
  level: number;
  owner: OwnerType | "BOTH";
  kind: RewardKind;
  title: string;
  description: string;
  /** Cosmetic: is the visual built and live. Material: always false until an admin enables it. */
  enabledByDefault: boolean;
}

export const REWARDS: readonly RewardDefinition[] = [
  { key: "passport", level: 1, owner: "BOTH", kind: "cosmetic", title: "Карьерный паспорт", description: "Персональная коллекционная карточка с экспортом в PNG", enabledByDefault: true },
  { key: "frame-silver", level: 2, owner: "BOTH", kind: "cosmetic", title: "Серебряная рамка", description: "Новая рамка паспорта и аватара в разделе", enabledByDefault: true },
  { key: "emblem-exclusive", level: 3, owner: "BOTH", kind: "cosmetic", title: "Эксклюзивная эмблема", description: "Эмблема уровня с кристаллическим ободом", enabledByDefault: true },
  { key: "theme-aurora", level: 4, owner: "BOTH", kind: "cosmetic", title: "Тема «Аврора»", description: "Дополнительная тема оформления паспорта", enabledByDefault: true },
  { key: "promo-release", level: 5, owner: "ARTIST", kind: "material", title: "Промокод на релиз", description: "Возможная скидка на релиз — условия задаёт администратор", enabledByDefault: false },
  { key: "portfolio-pro-style", level: 5, owner: "PARTNER", kind: "cosmetic", title: "Расширенное оформление портфолио", description: "Особая тема паспорта партнёра «Портфолио PRO»", enabledByDefault: true },
  { key: "smartlink-theme", level: 6, owner: "ARTIST", kind: "cosmetic", title: "Тема смарт-ссылки", description: "Эксклюзивная тема Legacy для смарт-ссылки (после её появления в редакторе смарт-ссылок)", enabledByDefault: false },
  { key: "showcase-theme", level: 6, owner: "PARTNER", kind: "cosmetic", title: "Тема витрины", description: "Эксклюзивная тема витрины (после её появления в редакторе витрин)", enabledByDefault: false },
  { key: "ai-credits", level: 7, owner: "BOTH", kind: "material", title: "Бонусные AI-кредиты", description: "Возможные AI-кредиты — объём задаёт администратор", enabledByDefault: false },
  { key: "passport-gold", level: 8, owner: "BOTH", kind: "cosmetic", title: "Золотой паспорт", description: "Золотое оформление паспорта", enabledByDefault: true },
  { key: "free-release", level: 9, owner: "ARTIST", kind: "material", title: "Бесплатный релиз", description: "Возможный бесплатный релиз — по решению администратора", enabledByDefault: false },
  { key: "extra-quota", level: 9, owner: "PARTNER", kind: "material", title: "Дополнительная квота", description: "Возможная квота дистрибуции — по решению администратора", enabledByDefault: false },
  { key: "frame-icon", level: 10, owner: "BOTH", kind: "cosmetic", title: "Рамка Icon / Elite Partner", description: "Эксклюзивная рамка десятого уровня", enabledByDefault: true },
  { key: "glaze-offer", level: 11, owner: "BOTH", kind: "material", title: "Предложения GLAZE", description: "Возможные специальные предложения GLAZE — по решению администратора", enabledByDefault: false },
  { key: "edition-legacy", level: 12, owner: "ARTIST", kind: "cosmetic", title: "ICECREAM LEGACY Edition", description: "Мифическое оформление паспорта", enabledByDefault: true },
  { key: "edition-black", level: 12, owner: "PARTNER", kind: "cosmetic", title: "ICECREAM BLACK Edition", description: "Чёрное оформление с золотыми контурами", enabledByDefault: true }
];

export function rewardsFor(owner: OwnerType): RewardDefinition[] {
  return REWARDS.filter((reward) => reward.owner === "BOTH" || reward.owner === owner);
}

/** Passport themes unlocked by level (cosmetic only). */
export function passportThemesFor(owner: OwnerType, level: number): string[] {
  const themes = ["classic"];
  if (level >= 4) themes.push("aurora");
  if (owner === "PARTNER" && level >= 5) themes.push("portfolio");
  if (level >= 8) themes.push("gold");
  if (level >= 12) themes.push(owner === "ARTIST" ? "legacy" : "black");
  return themes;
}

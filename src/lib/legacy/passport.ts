/**
 * What a passport shows. One function for the PNG export, the public link page and the cabinet card,
 * so hidden values can never leak through one of them: a field is present only if it was chosen AND the
 * owner's privacy settings allow it. Money is never on a passport.
 */
import type { LegacyView } from "./view";
import type { Rarity } from "./types";

export const PASSPORT_FIELDS = ["level", "xp", "joined", "releases", "streams", "geography", "achievements", "featured", "rarest", "progress"] as const;
export type PassportField = (typeof PASSPORT_FIELDS)[number];

export interface PassportBadge {
  id: string;
  title: string;
  icon: string;
  rarity: Rarity;
}

export interface PassportData {
  name: string;
  avatar: string | null;
  ownerType: "ARTIST" | "PARTNER";
  slogan: string;
  level?: number;
  levelTitle?: string;
  theme: string;
  xp?: number;
  joined?: string | null;
  releases?: string;
  streams?: string;
  countries?: string;
  achievements?: { unlocked: number; total: number };
  featured?: PassportBadge[];
  rarest?: PassportBadge | null;
  progress?: { remaining: number | null; percent: number };
  specialties?: string[];
  partnerStats?: Array<{ label: string; value: string }>;
}

export const SLOGANS = { ARTIST: "MY MUSIC. MY HISTORY. MY LEGACY.", PARTNER: "YOUR BUSINESS. YOUR LEGACY." } as const;

export function buildPassport(params: {
  view: LegacyView;
  owner: { name: string; avatar: string | null; joinedAt: string | null; specialties?: string[] };
  fields: readonly string[];
}): PassportData {
  const { view } = params;
  const chosen = new Set(params.fields);
  const prefs = view.preferences;
  const record = (key: string) => view.records.find((item) => item.key === key);
  const metric = (key: string) => view.achievements.find((card) => card.id === key);
  const publicCard = ({ id, title, icon, rarity }: PassportBadge): PassportBadge => ({ id, title, icon, rarity });

  const data: PassportData = {
    name: params.owner.name,
    avatar: params.owner.avatar,
    ownerType: view.ownerType,
    slogan: SLOGANS[view.ownerType],
    theme: prefs.theme
  };
  if (chosen.has("level")) {
    data.level = view.level.level;
    data.levelTitle = view.level.title;
  }
  if (chosen.has("xp")) data.xp = view.level.xp;
  if (chosen.has("joined")) data.joined = params.owner.joinedAt;
  if (chosen.has("achievements")) {
    const publicCards = view.achievements.filter((card) => !card.private);
    data.achievements = { unlocked: publicCards.filter((card) => card.status === "unlocked").length, total: publicCards.length };
  }
  // Featured and rarest never include private (financial) achievements on a passport.
  if (chosen.has("featured")) data.featured = view.featured.filter((card) => !card.private).slice(0, 5).map(publicCard);
  if (chosen.has("rarest")) data.rarest = view.rarest && !view.rarest.private ? publicCard(view.rarest) : null;
  if (chosen.has("progress")) data.progress = { remaining: view.level.remaining, percent: Math.round(view.level.progress * 100) };

  if (view.ownerType === "ARTIST") {
    if (chosen.has("releases")) {
      const released = record("released")?.value ?? (metric("A011")?.current !== null && metric("A011")?.current !== undefined ? String(metric("A011")!.current) : undefined);
      if (released) data.releases = released;
    }
    if (chosen.has("streams") && prefs.showStreams) {
      const total = metric("A026")?.current;
      if (typeof total === "number") data.streams = new Intl.NumberFormat("ru-RU").format(total);
    }
    if (chosen.has("geography") && prefs.showGeography) {
      const countries = record("countries")?.value;
      if (countries) data.countries = countries;
    }
  } else {
    data.specialties = params.owner.specialties ?? [];
    const stats: Array<{ label: string; value: string }> = [];
    const add = (label: string, id: string) => {
      const value = metric(id)?.current;
      if (typeof value === "number") stats.push({ label, value: new Intl.NumberFormat("ru-RU").format(value) });
    };
    if (chosen.has("releases")) {
      add("Завершено заказов", "P012");
      const clients = record("confirmed_clients")?.value;
      if (clients != null) stats.push({ label: "Подтверждённые клиенты", value: clients });
      add("Завершено проектов", "P024");
      add("Релизов клиентов", "P032");
      add("Привлечено артистов", "P042");
    }
    data.partnerStats = stats;
  }
  return data;
}

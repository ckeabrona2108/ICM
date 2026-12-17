import type { OwnerType } from "./types";

/**
 * Themed collections. Completing one opens a cosmetic frame only — no XP outside the catalog.
 * Only achievements that are live count towards a collection's total.
 */
export interface CollectionDefinition {
  key: string;
  owner: OwnerType;
  title: string;
  description: string;
  /** Glyph shown on the collection cover. */
  cover: string;
  items: string[];
  /** Cosmetic frame key opened on completion. */
  frame: string;
}

const range = (prefix: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => `${prefix}${String(from + index).padStart(3, "0")}`);

export const COLLECTIONS: readonly CollectionDefinition[] = [
  { key: "first-steps", owner: "ARTIST", title: "Первые шаги", description: "С чего начинается любая музыкальная история", cover: "door", items: range("A", 1, 10), frame: "frame-dawn" },
  { key: "discography", owner: "ARTIST", title: "Дискография", description: "Релиз за релизом — твоя полка пластинок", cover: "stack", items: range("A", 11, 25), frame: "frame-vinyl" },
  { key: "hitmaker", owner: "ARTIST", title: "Хитмейкер", description: "Треки, которые слушают снова и снова", cover: "flame", items: [...range("A", 26, 45)], frame: "frame-flame" },
  { key: "international", owner: "ARTIST", title: "Международный артист", description: "Твоя музыка без границ", cover: "globe", items: range("A", 66, 75), frame: "frame-orbit" },
  { key: "comeback", owner: "ARTIST", title: "Возвращение", description: "Перерывы — часть пути, а не его конец", cover: "phoenix", items: ["A054", "A055", "A119"], frame: "frame-phoenix" },
  { key: "music-business", owner: "ARTIST", title: "Музыкальный бизнес", description: "Музыка как профессия", cover: "coin", items: range("A", 56, 65), frame: "frame-gold-coin" },
  { key: "professional", owner: "ARTIST", title: "Профессионал", description: "Чистые релизы, тексты и инструменты", cover: "shield", items: range("A", 96, 105), frame: "frame-steel" },
  { key: "icecream-secrets", owner: "ARTIST", title: "Секреты ICECREAMMUSIC", description: "То, что не написано на витрине", cover: "cone", items: range("A", 116, 120), frame: "frame-ice" },
  { key: "legendary-heritage", owner: "ARTIST", title: "Легендарное наследие", description: "Годы музыки на платформе", cover: "monument", items: range("A", 106, 115), frame: "frame-monument" },
  { key: "partner-connect", owner: "PARTNER", title: "Partner Connect", description: "От первого подключения до релизов клиентов", cover: "connectNodes", items: range("P", 62, 67), frame: "frame-partner-connect" },
  { key: "studio-life", owner: "PARTNER", title: "Студийная жизнь", description: "Проекты, мастера и сроки", cover: "desk", items: range("P", 21, 30), frame: "frame-studio" },
  { key: "partner-business", owner: "PARTNER", title: "Музыкальный бизнес", description: "Витрина, заявки и заказы", cover: "briefcase", items: [...range("P", 1, 20)], frame: "frame-business" },
  { key: "gold-partner", owner: "PARTNER", title: "Золотой партнёр", description: "Релизы клиентов, привлечение и годы вместе", cover: "laurel", items: [...range("P", 31, 50), "P057", "P058", "P059", "P060"], frame: "frame-gold-partner" }
];

export function collectionsFor(owner: OwnerType): CollectionDefinition[] {
  return COLLECTIONS.filter((collection) => collection.owner === owner);
}

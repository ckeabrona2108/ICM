export type ShowcaseKind = "beat" | "studio" | "design" | "label" | "other";

/** The showcase leads with what this kind of partner sells: beats, the studio, covers or releases. */
export function showcaseKind(specialties: readonly string[]): ShowcaseKind {
  const has = (...names: string[]) => names.some((name) => specialties.includes(name));
  if (has("Студия звукозаписи")) return "studio";
  if (has("Битмейкер", "Музыкальный продюсер", "Аранжировщик")) return "beat";
  if (has("Дизайнер обложек", "Видеограф")) return "design";
  if (has("Музыкальный лейбл", "Дистрибьютор")) return "label";
  if (has("Звукорежиссёр", "Инженер сведения и мастеринга")) return "studio";
  return "other";
}

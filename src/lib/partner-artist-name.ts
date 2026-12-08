/** "Вася, Петя feat. Маша" → "Вася": a label's releases are grouped by their first main artist. */
export function primaryArtistName(performer: string | null | undefined): string {
  const text = String(performer ?? "").trim();
  if (!text) return "Без артиста";
  return text.split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b)\s*/iu)[0]?.trim() || text;
}

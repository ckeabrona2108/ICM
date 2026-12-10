/**
 * The artist a label's release is grouped under: its first main artist, by stage name.
 *
 * Labels write the performer in many ways: "Вася, Петя feat. Маша", "Malika (Щербакова Малика)" (stage name,
 * then the real name) or "Шведов Андрей Александрович(YUNG$HVED) Ульянов Иван(Evianway)" (real name, then the
 * stage name). The stage name is kept, the real name dropped.
 */
export function primaryArtistName(performer: string | null | undefined): string {
  const text = String(performer ?? "").replace(/\s+/gu, " ").trim();
  if (!text || text.toLowerCase() === "null") return "Без артиста";

  // "Real Name(Stage) Other Real(Other)": several artists, each a real name with the stage name after it.
  const realThenStage = /^([^(),]+?)\s*\(([^()]+)\)/u.exec(text);
  if (realThenStage) {
    const before = realThenStage[1].trim();
    const inside = realThenStage[2].trim();
    const words = before.split(" ").filter(Boolean);
    const looksLikeFullName = words.length >= 2 && words.every((word) => /^[А-ЯЁA-Z][а-яёa-z-]+$/u.test(word));
    const insideIsShort = inside.split(" ").length <= 2 && !inside.includes(",");
    if (looksLikeFullName && insideIsShort) return inside;
  }

  // Otherwise the stage name comes first: drop any "(real name)" and take the first of several artists.
  const withoutParens = text.replace(/\s*\([^()]*\)/gu, " ").replace(/\s+/gu, " ").trim();
  const first = withoutParens.split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b)\s*/iu)[0]?.trim();
  return first || withoutParens || text;
}

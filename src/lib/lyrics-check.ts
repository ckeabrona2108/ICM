/**
 * «Проверить текст» in the release wizard: is the lyrics text clean enough for the stores?
 *
 * Two layers. Format rules run here for free (section tags, «x2», links, timestamps, empty lines):
 * stores reject or strip those. Then one short AI pass looks for what rules cannot see: typos,
 * swearing (Explicit) and drug mentions (the 224-ФЗ mark). The AI never decides on its own whether
 * a release passes moderation; it only gives the artist hints before sending.
 */

export const LYRICS_CHECK_MAX_CHARS = 8000;

export type LyricsIssueKind = "format" | "typo" | "explicit" | "drugs";

export interface LyricsIssue {
  kind: LyricsIssueKind;
  /** 1-based line in the artist's text, when the issue sits on one line. */
  line: number | null;
  /** The piece of text the issue is about. */
  text: string;
  /** What to do, in plain Russian. */
  hint: string;
  /** A replacement for `text` on that line (typo fix or clean variant); empty when there is none. */
  fix?: string;
  /** The whole line as the artist wrote it, so the artist and the admin see where it is. */
  lineText?: string;
  /** For drugs: what the fragment refers to, in a word or two («марихуана», «кокаин»). */
  about?: string;
  /** For drugs: whole clean lines to pick from (`fix` is the first of them). */
  variants?: string[];
  /** `fix` is the whole new line, not a replacement for `text` (drug lines are rewritten whole). */
  replacesLine?: boolean;
}

export interface LyricsCheckResult {
  issues: LyricsIssue[];
  /** The text has words that need the Explicit mark. */
  explicit: boolean;
  /** The text mentions drugs or psychotropic substances. */
  drugs: boolean;
  /** The same text with the safe fixes applied (format and typos), or null when nothing changes. */
  corrected: string | null;
  /** False when only the free format rules ran (AI unavailable). */
  aiChecked: boolean;
}

const SECTION_WORD = "(?:(?:перв|втор|трет|четв|пят|последн|финальн|1|2|3|4)[\\p{L}-]*\\s+)?(?:куплет|припев|бридж|пре-?припев|интро|аутро|проигрыш|хук|verse|chorus|bridge|pre-?chorus|intro|outro|hook)(?![\\p{L}])";
// A bare tag («Куплет 1:», «Припев (x2)») or a tag in brackets («[Куплет 1: Feduk]»); a real line that
// merely starts with «Хук…» stays untouched.
const SECTION_TAG = new RegExp(
  `^\\s*(?:[\\[(]\\s*${SECTION_WORD}[^\\])\\n]{0,40}[\\])]|${SECTION_WORD}(?:\\s*[\\d№#.]+)?(?:\\s*[(\\[]?\\s*[xх×]\\s*\\d+\\s*[)\\]]?)?)\\s*:?\\s*$`,
  "iu"
);
const REPEAT_MARK = /(?:^|\s)[(\[]?\s*(?:[xх×]\s*\d+|\d+\s*[xх×])\s*[)\]]?\s*$/iu;
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[\w.-]+\.(?:ru|com|net|org|me|io|рф)\b/iu;
const TIMESTAMP = /\[?\b\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]?/u;
const CHORD_LINE = /^\s*(?:[A-H](?:#|b)?(?:m|maj|min|dim|sus|add)?\d*(?:\/[A-H](?:#|b)?)?\s+){2,}[A-H]?\S*\s*$/u;

/** Free format rules. They never need the network. */
export function findLyricsFormatIssues(lyrics: string): LyricsIssue[] {
  const issues: LyricsIssue[] = [];
  const lines = lyrics.replace(/\r\n?/gu, "\n").split("\n");
  let emptyRun = 0;
  lines.forEach((raw, index) => {
    const line = index + 1;
    const text = raw.trim();
    if (!text) {
      emptyRun += 1;
      if (emptyRun === 2) issues.push({ kind: "format", line, text: "", hint: "Две пустые строки подряд: между частями песни оставьте одну." });
      return;
    }
    emptyRun = 0;
    if (SECTION_TAG.test(text)) {
      issues.push({ kind: "format", line, text, hint: "Подписи частей («Куплет», «Припев») площадки не принимают — уберите строку." });
      return;
    }
    if (REPEAT_MARK.test(text)) {
      issues.push({ kind: "format", line, text, hint: "Вместо «x2» напишите повтор строк полностью." });
    }
    if (LINK.test(text)) {
      issues.push({ kind: "format", line, text, hint: "Ссылки и сайты в тексте трека запрещены — уберите их." });
    }
    if (TIMESTAMP.test(text)) {
      issues.push({ kind: "format", line, text, hint: "Тайм-коды сюда не нужны: для синхронного текста есть отдельный файл ниже." });
    }
    if (CHORD_LINE.test(text)) {
      issues.push({ kind: "format", line, text, hint: "Похоже на аккорды — в тексте трека их быть не должно." });
    }
  });
  return issues;
}

/** The same text without section tags, «x2» marks and double empty lines. */
export function applyLyricsFormatFixes(lyrics: string): string {
  const out: string[] = [];
  for (const raw of lyrics.replace(/\r\n?/gu, "\n").split("\n")) {
    const text = raw.replace(/\s+$/u, "");
    if (SECTION_TAG.test(text.trim())) continue;
    const cleaned = text.replace(REPEAT_MARK, "").replace(/\s+$/u, "");
    if (!cleaned.trim() && (out.length === 0 || !out[out.length - 1].trim())) continue;
    out.push(cleaned);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out.join("\n");
}

export const LYRICS_CHECK_SYSTEM_PROMPT = [
  "Ты проверяешь текст песни перед отправкой на музыкальные площадки (Яндекс Музыка, VK, Apple Music, Spotify).",
  "Найди только три вещи:",
  "1) явные опечатки и орфографические ошибки (не трогай сленг, авторские слова, намеренные искажения, рифму и пунктуацию стиха);",
  "2) нецензурную лексику и грубый мат — тогда трек нужно отметить Explicit;",
  "3) упоминания наркотиков или психотропных веществ, в том числе сленгом и намёками (трава, дурь, кокс, мефедрон, «накуриться», закладки) — по 224-ФЗ такой трек не пройдёт без clean-версии.",
  "Не оценивай смысл и качество текста и не давай советов по творчеству.",
  "Для typo в fix — правильное написание фрагмента. Для explicit fix пустой.",
  "Для drugs: в text — само упоминание (слово или пара слов); в about — что упомянуто, одним-двумя словами без скобок; в fixes — три разных варианта всей строки целиком, где нет ни одного вещества, ни сленга, ни намёка на них. Смысл и настроение строки сохрани, размер и рифму — по возможности. Нельзя повторять исходную строку.",
  "Ответь строго одним JSON-объектом без пояснений и без markdown:",
  '{"explicit": boolean, "drugs": boolean, "issues": [{"kind": "typo"|"explicit"|"drugs", "line": number|null, "text": "фрагмент как в тексте", "fix": "для typo: исправленный фрагмент, иначе пустая строка", "fixes": ["для drugs: три новые строки"], "about": "для drugs: что упомянуто, иначе пустая строка"}]}',
  "Номер строки считай с 1 по исходному тексту. Не больше 20 пунктов. Если всё чисто — пустой список и false."
].join("\n");

export function buildLyricsCheckPrompt(lyrics: string, language: string | null): string {
  const numbered = lyrics
    .replace(/\r\n?/gu, "\n")
    .split("\n")
    .map((line, index) => `${index + 1}: ${line}`)
    .join("\n");
  return `${language ? `Язык трека: ${language}.\n` : ""}Текст песни (номер строки, двоеточие, строка):\n${numbered}`;
}

type RawAiIssue = { kind?: unknown; line?: unknown; text?: unknown; fix?: unknown; fixes?: unknown; about?: unknown };

/** Word stems that still mean drugs; a «clean» line with any of them is not clean. */
const DRUG_STEMS = /(?<![\p{L}])(?:наркот|наркоман|спайс|кокс|кокаин|мефедрон|героин|гашиш|марихуан|канабис|каннабис|конопл|амфетамин|метамфетамин|экстази|мдма|mdma|лсд|lsd|закладк|накур|обкур|укур|травк|барыг|ширн|ширя|снюх|нюхал|понюх|кодеин|ксанакс|xanax|weed|cocaine|heroin|(?:меф|гаш|дурь|дури|трава|траву|травы|травой|шишки|косяк|колёса|колеса|спиды?|грибы|соли|солями|coke|meth)(?![\p{L}]))/iu;

function compactLine(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** A rewritten line the artist may take: not the old line again, no mention left, no drug words. */
export function isCleanDrugVariant(variant: string, lineText: string, mention: string): boolean {
  const value = variant.trim();
  if (!value || value.length > 200) return false;
  if (compactLine(value) === compactLine(lineText)) return false;
  if (mention && value.toLowerCase().includes(mention.toLowerCase().trim())) return false;
  return !DRUG_STEMS.test(value);
}

/** Up to three different clean variants, in the model's order. */
export function cleanDrugVariants(candidates: unknown[], lineText: string, mention: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const value = candidate.trim().replace(/^[«"]+|[»"]+$/gu, "");
    const key = compactLine(value);
    if (seen.has(key) || !isCleanDrugVariant(value, lineText, mention)) continue;
    seen.add(key);
    out.push(value);
    if (out.length === 3) break;
  }
  return out;
}

/** Reads the model answer; anything unexpected is dropped instead of shown. */
export function parseLyricsAiAnswer(
  raw: string,
  lyrics: string
): { explicit: boolean; drugs: boolean; issues: Array<LyricsIssue & { fix: string }> } | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let data: { explicit?: unknown; drugs?: unknown; issues?: unknown };
  try {
    data = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  const lines = lyrics.replace(/\r\n?/gu, "\n").split("\n");
  const issues = (Array.isArray(data.issues) ? data.issues : []).slice(0, 20).flatMap((item: RawAiIssue) => {
    const kind: Exclude<LyricsIssueKind, "format"> | null = item.kind === "typo" || item.kind === "explicit" || item.kind === "drugs" ? item.kind : null;
    const text = typeof item.text === "string" ? item.text.trim().slice(0, 200) : "";
    if (!kind || !text) return [];
    let line = typeof item.line === "number" && Number.isInteger(item.line) && item.line >= 1 && item.line <= lines.length ? item.line : null;
    // The model sometimes miscounts lines: trust the fragment, find the line it really sits on.
    if (!line || !lines[line - 1]?.toLowerCase().includes(text.toLowerCase())) {
      const found = lines.findIndex((value) => value.toLowerCase().includes(text.toLowerCase()));
      line = found >= 0 ? found + 1 : null;
    }
    const lineText = line ? lines[line - 1].trim() : "";
    const variants = kind === "drugs"
      ? cleanDrugVariants([...(Array.isArray(item.fixes) ? item.fixes : []), item.fix], lineText, text)
      : [];
    const fix = kind === "typo" && typeof item.fix === "string" ? item.fix.trim().slice(0, 200) : kind === "drugs" ? variants[0] ?? "" : "";
    const about = kind === "drugs" && typeof item.about === "string" ? item.about.replace(/\s*\(.*$/u, "").trim().slice(0, 40) : "";
    const hint = kind === "typo"
      ? fix ? `Возможно, опечатка: «${text}» → «${fix}».` : `Проверьте написание: «${text}».`
      : kind === "explicit"
        ? "Ненормативная лексика — отметьте трек как Explicit."
        : `Упоминание запрещённых веществ${about ? ` (${about})` : ""}. С такой строкой трек не пройдёт модерацию: перезапишите её в аудио и замените в тексте${fix ? `, например: «${fix}»` : ""}.`;
    const replacesLine = kind === "drugs" && Boolean(fix);
    return [{ kind, line, text, fix, hint, lineText, about, replacesLine, ...(kind === "drugs" ? { variants } : {}) } as LyricsIssue & { fix: string }];
  });
  return {
    explicit: data.explicit === true || issues.some((issue) => issue.kind === "explicit"),
    drugs: data.drugs === true || issues.some((issue) => issue.kind === "drugs"),
    issues
  };
}

/** sha256 of the text as the check saw it: the same lyrics reuse a saved check. */
export function normalizeLyricsForHash(lyrics: string): string {
  return lyrics.replace(/\r\n?/gu, "\n").split("\n").map((line) => line.trim()).join("\n").trim();
}

/** Applies typo fixes only on the line the model pointed at, and only when the fragment is there. */
export function applyTypoFixes(
  lyrics: string,
  fixes: Array<{ line: number | null; text: string; fix?: string; replacesLine?: boolean }>
): string {
  const lines = lyrics.replace(/\r\n?/gu, "\n").split("\n");
  for (const { line, text, fix, replacesLine } of fixes) {
    if (!line || !fix || fix === text) continue;
    const current = lines[line - 1];
    if (replacesLine) {
      // Only while the line still has the fragment: a line the artist already rewrote stays theirs.
      if (current?.toLowerCase().includes(text.toLowerCase())) lines[line - 1] = fix;
      continue;
    }
    if (current?.includes(text)) lines[line - 1] = current.replace(text, fix);
  }
  return lines.join("\n");
}

export const LYRICS_LAYOUT_SYSTEM_PROMPT = [
  "Тебе дают текст песни, набранный сплошным абзацем или с неверными переносами.",
  "Разбей его на строки так, как он поётся: одна строка — одна фраза, части песни (куплеты, припевы) раздели одной пустой строкой.",
  "Слова, их порядок, буквы и регистр не меняй, ничего не добавляй и не удаляй. Знаки препинания в конце строк можно убрать.",
  "Каждую строку начинай с заглавной буквы.",
  "Подписи частей («Куплет», «Второй куплет», «Припев») не оставляй: на их месте просто пустая строка. Не пиши номера и пояснения.",
  "Ответь только готовым текстом, без кавычек и markdown."
].join("\n");

/** Words of a text in order, without punctuation and case: the layout pass must keep them as they are. */
export function lyricsWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/ё/gu, "е")
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);
}

/**
 * Accepts the AI layout only when the words did not change; returns the tidy text or null.
 * The one thing it may drop is a section caption («Припев», «Второй куплет») the artist typed inline.
 */
export function acceptLyricsLayout(original: string, laidOut: string): string | null {
  const lines = laidOut
    .replace(/^```[a-z]*\n?|```$/giu, "")
    .replace(/\r\n?/gu, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => !SECTION_TAG.test(line));
  const cleaned = lines
    .map((line) => (line ? line.charAt(0).toLocaleUpperCase("ru") + line.slice(1) : line))
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  if (!cleaned) return null;
  const before = lyricsWords(original);
  const after = lyricsWords(cleaned);
  // Walk both word lists; a word missing from the layout is allowed only as part of a caption.
  let j = 0;
  for (let i = 0; i < before.length; i += 1) {
    if (before[i] === after[j]) {
      j += 1;
      continue;
    }
    const rest = before.slice(i, i + 3);
    const caption = [3, 2, 1].find((size) => rest.length >= size && SECTION_TAG.test(rest.slice(0, size).join(" ")));
    if (!caption) return null;
    i += caption - 1;
  }
  return j === after.length ? cleaned : null;
}

export const LYRICS_REWRITE_SYSTEM_PROMPT = [
  "Ты помогаешь артисту убрать из строки песни упоминание наркотиков, чтобы трек прошёл модерацию площадок.",
  "Перепиши строку тремя разными способами. В новых строках не должно быть ни веществ, ни сленга, ни намёков на них.",
  "Сохрани смысл, настроение и лексику артиста (мат можно оставить), размер и рифму с соседними строками — по возможности.",
  "Не повторяй исходную строку и не объясняй ничего.",
  'Ответь строго одним JSON-объектом без markdown: {"variants": ["строка 1", "строка 2", "строка 3"]}'
].join("\n");

/** The line, what to remove, and its neighbours so the rhyme can hold. */
export function buildLyricsRewritePrompt(params: { lineText: string; mention: string; before?: string; after?: string }): string {
  return [
    params.before ? `Строка перед: ${params.before}` : null,
    `Строка: ${params.lineText}`,
    params.after ? `Строка после: ${params.after}` : null,
    `Убрать: ${params.mention}`
  ].filter(Boolean).join("\n");
}

export function parseLyricsRewriteAnswer(raw: string, lineText: string, mention: string): string[] {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  try {
    const data = JSON.parse(raw.slice(start, end + 1)) as { variants?: unknown };
    return Array.isArray(data.variants) ? cleanDrugVariants(data.variants, lineText, mention) : [];
  } catch {
    return [];
  }
}

/** One drug line the artist rewrote, kept so the moderator sees what was there before. */
export interface LyricsLineEdit {
  line: number;
  from: string;
  to: string;
  mention: string;
  at: string;
}

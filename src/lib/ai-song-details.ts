/**
 * Songs from AI Studio, like Suno: a title, a cover, the lyrics (with timings when the model gives
 * them) and, on request, the stems. Everything lives in ai_generations.parameters, so no new table.
 * Pure helpers only: the server parts are in ai-song-extras.ts.
 */

export const SONG_TITLE_MAX = 80;

export type SongLyricLine = { text: string; startMs: number | null; endMs: number | null };
export type SongLyricSection = { label: string; lines: SongLyricLine[] };

/** What the studio shows for a song. */
export interface SongView {
  title: string;
  coverUrl: string | null;
  style: string;
  lyrics: string;
  sections: SongLyricSection[];
  durationMs: number | null;
  stems: Array<{ name: string; label: string; url: string }>;
  stemsTokens: number;
}

/** Stem names Demucs gives, in the order shown, with Russian labels. */
export const SONG_STEM_LABELS: Record<string, string> = {
  vocals: "Вокал",
  drums: "Барабаны",
  bass: "Бас",
  guitar: "Гитара",
  piano: "Пианино",
  other: "Остальное"
};

const SECTION_LABELS: Array<[RegExp, string]> = [
  [/pre-?chorus/iu, "Пред-припев"],
  [/chorus|hook/iu, "Припев"],
  [/verse/iu, "Куплет"],
  [/bridge/iu, "Бридж"],
  [/intro/iu, "Интро"],
  [/outro/iu, "Аутро"],
  [/instrumental|interlude|solo/iu, "Проигрыш"]
];

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asNumber(value: unknown): number | null {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : null;
}

function sectionLabel(raw: unknown): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return "";
  for (const [pattern, label] of SECTION_LABELS) if (pattern.test(text)) return label;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Lyrics sections from a model result (Mureka returns `lyrics_sections` with timed lines).
 * Tolerant of shapes: unknown fields are skipped, times in seconds become milliseconds.
 */
export function readModelLyricSections(output: unknown, durationMs: number | null = null): SongLyricSection[] {
  const raw = asRecord(output).lyrics_sections ?? asRecord(asRecord(output).data).lyrics_sections;
  if (!Array.isArray(raw)) return [];
  const sections: SongLyricSection[] = [];
  let maxTime = 0;
  for (const item of raw.slice(0, 60)) {
    const section = asRecord(item);
    const linesRaw = Array.isArray(section.lines) ? section.lines : [];
    const lines: SongLyricLine[] = [];
    for (const lineItem of linesRaw.slice(0, 80)) {
      const line = asRecord(lineItem);
      const text = typeof line.text === "string" ? line.text.trim() : typeof lineItem === "string" ? lineItem.trim() : "";
      if (!text) continue;
      const startMs = asNumber(line.start ?? line.start_time ?? line.startMs);
      const endMs = asNumber(line.end ?? line.end_time ?? line.endMs);
      maxTime = Math.max(maxTime, endMs ?? 0, startMs ?? 0);
      lines.push({ text: text.slice(0, 300), startMs, endMs });
    }
    if (lines.length > 0) {
      sections.push({ label: sectionLabel(section.section_type ?? section.type ?? section.name), lines });
    }
  }
  // Seconds, not milliseconds: a 3-minute song ends at 180, not 180 000.
  const inSeconds = maxTime > 0 && (durationMs ? maxTime < durationMs / 100 : maxTime < 1000);
  if (inSeconds) {
    for (const section of sections) {
      for (const line of section.lines) {
        line.startMs = line.startMs == null ? null : Math.round(line.startMs * 1000);
        line.endMs = line.endMs == null ? null : Math.round(line.endMs * 1000);
      }
    }
  }
  return sections;
}

/** The artist's own lyrics («[Куплет] …» blocks) as sections without timings. */
export function splitOwnLyrics(text: string): SongLyricSection[] {
  const sections: SongLyricSection[] = [];
  let current: SongLyricSection | null = null;
  for (const raw of text.replace(/\r\n?/gu, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const tag = /^\[([^\]]+)\]\s*(.*)$/u.exec(line);
    if (tag) {
      current = { label: sectionLabel(tag[1]), lines: [] };
      sections.push(current);
      if (tag[2]) current.lines.push({ text: tag[2], startMs: null, endMs: null });
      continue;
    }
    if (!current) {
      current = { label: "", lines: [] };
      sections.push(current);
    }
    current.lines.push({ text: line, startMs: null, endMs: null });
  }
  return sections.filter((section) => section.lines.length > 0);
}

/** Plain text for «Ремикс» and copying: «[Припев]» headers and lines. */
export function lyricSectionsToText(sections: SongLyricSection[]): string {
  return sections
    .map((section) => [section.label ? `[${section.label}]` : "", ...section.lines.map((line) => line.text)].filter(Boolean).join("\n"))
    .join("\n\n");
}

function cleanTitle(text: string): string {
  const cleaned = text
    .replace(/[\[\]()«»"“”]/gu, "")
    .replace(/[.,!?;:…—-]+$/u, "")
    .replace(/\s+/gu, " ")
    .trim();
  const words = cleaned.split(" ").slice(0, 6).join(" ");
  const title = words.length > 40 ? `${words.slice(0, 40).trim()}…` : words;
  return title ? title.charAt(0).toUpperCase() + title.slice(1) : "";
}

/**
 * A song title like Suno gives: the first line of the chorus, else the first sung line,
 * else the first words of the description. The artist can rename it.
 */
export function buildSongTitle(params: { sections: SongLyricSection[]; prompt: string; style: string }): string {
  const chorus = params.sections.find((section) => /^(припев|хук)/iu.test(section.label));
  const line =
    chorus?.lines[0]?.text ?? params.sections.find((section) => !/^(интро|вступление)/iu.test(section.label))?.lines[0]?.text;
  const fromLyrics = line ? cleanTitle(line) : "";
  if (fromLyrics) return fromLyrics;
  const fromPrompt = cleanTitle(params.prompt.split(/[.\n]/u)[0] ?? "");
  if (fromPrompt) return fromPrompt;
  return cleanTitle(params.style) || "Без названия";
}

/** Prompt for the song's cover: the mood of the song, no letters on the picture. */
export function buildSongCoverPrompt(params: { title: string; style: string; prompt: string }): string {
  const mood = [params.style, params.prompt.split("\n")[0]].filter(Boolean).join(", ").slice(0, 300);
  return [
    "Square music single cover art, striking and cinematic, album artwork",
    mood ? `mood and genre: ${mood}` : "",
    `theme: ${params.title}`,
    "no text, no letters, no words, no logos, no watermark"
  ]
    .filter(Boolean)
    .join(". ");
}

/** Song length in seconds for pricing stems: what the model reported, else the asked length, else 3 minutes. */
export function songSecondsForStems(durationMs: number | null, lengthParam?: string): number {
  if (durationMs && durationMs > 0) return Math.ceil(durationMs / 1000);
  const asked = Number(lengthParam);
  return Number.isFinite(asked) && asked > 0 ? asked : 180;
}

export interface StoredSongDetails {
  title?: string;
  sections?: SongLyricSection[];
  durationMs?: number | null;
  coverStorageKey?: string;
  stems?: Record<string, string>;
}

/** Song details kept in a generation's parameters (`song`). */
export function readStoredSongDetails(parameters: unknown): StoredSongDetails {
  const song = asRecord(asRecord(parameters).song);
  const stemsRaw = asRecord(song.stems);
  const stems: Record<string, string> = {};
  for (const [name, key] of Object.entries(stemsRaw)) if (typeof key === "string" && key) stems[name] = key;
  return {
    title: typeof song.title === "string" ? song.title : undefined,
    sections: Array.isArray(song.sections) ? (song.sections as SongLyricSection[]) : undefined,
    durationMs: asNumber(song.durationMs),
    coverStorageKey: typeof song.coverStorageKey === "string" ? song.coverStorageKey : undefined,
    stems
  };
}

export function songFileUrl(generationId: string, part: string, download = false): string {
  const search = new URLSearchParams({ part });
  if (download) search.set("download", "1");
  return `/api/ai/generations/${generationId}/file?${search.toString()}`;
}

/** Everything the studio needs to show one song, from its stored generation. */
export function buildSongView(params: {
  id: string;
  prompt: string;
  parameters: unknown;
  stemsTokenCost: (seconds: number) => number;
}): SongView {
  const stored = readStoredSongDetails(params.parameters);
  const parameters = asRecord(params.parameters);
  const lyricsMode = parameters.Mode === "lyrics";
  const style = typeof parameters.Style === "string" ? parameters.Style : "";
  const sections =
    stored.sections && stored.sections.length > 0 ? stored.sections : lyricsMode ? splitOwnLyrics(params.prompt) : [];
  const title = stored.title || buildSongTitle({ sections, prompt: lyricsMode ? "" : params.prompt, style });
  const stems = Object.keys(SONG_STEM_LABELS)
    .filter((name) => stored.stems?.[name])
    .map((name) => ({ name, label: SONG_STEM_LABELS[name] ?? name, url: songFileUrl(params.id, `stem-${name}`) }));
  return {
    title,
    coverUrl: stored.coverStorageKey ? songFileUrl(params.id, "cover") : null,
    style,
    lyrics: lyricSectionsToText(sections),
    sections,
    durationMs: stored.durationMs ?? null,
    stems,
    stemsTokens: params.stemsTokenCost(songSecondsForStems(stored.durationMs ?? null, typeof parameters.Length === "string" ? parameters.Length : undefined))
  };
}

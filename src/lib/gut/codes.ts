/**
 * GUT is our partner code in Zvonko («ПО КОД»): GUT200658, one per track. This file holds the pure
 * part: reading and writing codes, comparing names, reading the old Google sheet.
 */

/** Numbers of the current series; earlier ones (GUT12980) exist in old reports only. */
export const GUT_SERIES_START = 200001;
export const GUT_SERIES_END = 999999;

export type GutSource = "legacy" | "release" | "transfer" | "manual";
export type GutStatus = "moderation" | "returned" | "shipped" | "transfer" | "transferred" | "reserved" | "legacy" | "removed" | "free" | "void";

/** A release sent back for changes keeps its number this long. */
export const GUT_RETURN_DAYS = 30;
/** A deleted release is still being taken down from the stores: its number waits this long. */
export const GUT_REMOVED_DAYS = 180;

export const GUT_STATUS_LABEL: Record<GutStatus, string> = {
  moderation: "На модерации",
  returned: "На доработке",
  shipped: "Принят",
  transfer: "Перенос идёт",
  transferred: "Перенесён",
  reserved: "Занят вручную",
  legacy: "Из старой таблицы",
  removed: "Удалён, номер ждёт",
  free: "Свободен",
  void: "Не используется"
};

export function formatGut(value: number): string {
  return `GUT${value}`;
}

/** "gut 200 418" → 200418; null when it is not one code. */
export function parseGut(value: unknown): number | null {
  const match = /^GUT(\d{4,6})$/u.exec(String(value ?? "").replace(/\s+/gu, "").toUpperCase());
  return match ? Number(match[1]) : null;
}

/** One code or a range «GUT200006 - GUT200017». */
export function parseGutRange(value: unknown): { from: number; to: number } | null {
  const parts = String(value ?? "").split(/\s*[-–—]\s*/u).filter(Boolean);
  if (parts.length === 0 || parts.length > 2) return null;
  const from = parseGut(parts[0]);
  const to = parts.length === 2 ? parseGut(parts[1]) : from;
  // A slip like GUT200006 - GUT300017 must not eat a hundred thousand numbers.
  if (from === null || to === null || to < from || to - from > 500) return null;
  return { from, to };
}

/** GUT200658, GUT200659, GUT200661 → «GUT200658–200659, GUT200661». */
export function describeGuts(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let end = i;
    while (sorted[end + 1] === sorted[end]! + 1) end += 1;
    parts.push(end === i ? formatGut(sorted[i]!) : `${formatGut(sorted[i]!)}–${sorted[end]}`);
    i = end + 1;
  }
  return parts.join(", ");
}

/** For comparing titles: case, spaces, punctuation, ё and Latin accents do not matter. */
export function nameKey(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ё/gu, "е")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function artistParts(value: string | null | undefined): string[] {
  return (value ?? "")
    // «NICK (Фамилия Имя)», «Фамилия Имя (NICK)»: either part may be the stage name.
    .split(/\s*[,;&/|()]\s*|\s+(?:feat|ft|prod|x|х)\.?\s+/iu)
    .filter((part) => nameKey(part) !== "");
}
const artistKeys = (value: string | null | undefined) => artistParts(value).map(nameKey);

const LATIN: Record<string, string> = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };
/** «Мария Иванова» and «Maria Ivanova» give the same words. */
const latinWords = (value: string) => value.trim().split(/\s+/u).map((word) => nameKey(word).replace(/[а-я]/gu, (letter) => LATIN[letter] ?? letter).replace(/iya/gu, "ia")).filter(Boolean);
const PATRONYMIC = /(?:вич|ьич|овна|евна|ична)$/iu;

/** A passport name or a bare number: the first site had them in the artist field instead of the stage name. */
export function isNotStageName(value: string | null | undefined): boolean {
  const parts = artistParts(value);
  return parts.length > 0 && parts.every((part) => {
    const words = part.trim().split(/\s+/u);
    return /^\d+$/u.test(part.trim()) || (words.length >= 2 && words.length <= 4 && words.every((word) => /^[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?$/u.test(word)));
  });
}

/** «Екатерина Иванова» or «IVANOVA» against «Иванова Екатерина Петровна». */
function isSamePerson(artist: string, credited: string): boolean {
  const left = latinWords(artist);
  if (left.join("").length < 6) return false;
  return artistParts(credited).some((part) => {
    if (left.length < 2 && !part.trim().split(/\s+/u).some((word) => PATRONYMIC.test(word))) return false;
    const right = new Set(latinWords(part));
    return left.every((word) => right.has(word));
  });
}

/** «NABLOCKE 70» → «nablocke»: the old sheet has names whose last number Google counted up by itself. */
const withoutNumber = (key: string) => key.replace(/\d+$/u, "") || key;

/** True when the two artist lines share at least one artist. */
export function sharesArtist(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = artistKeys(a);
  const right = new Set(artistKeys(b));
  if (left.some((key) => right.has(key))) return true;
  if (artistParts(a).some((part) => isSamePerson(part, b ?? ""))) return true;
  const bare = new Set([...right].map(withoutNumber).filter((key) => key.length >= 4));
  return left.map(withoutNumber).some((key) => bare.has(key));
}

export interface LegacyRow {
  from: number;
  to: number;
  artist: string;
  title: string;
}

export interface LegacySheet {
  rows: LegacyRow[];
  /** Codes standing in the sheet twice: the first row wins. */
  repeated: number[];
  /** Lines with something in the code column that is not a code. */
  unreadable: Array<{ line: number; text: string }>;
}

/** Reads the old sheet: code or range, artist, title. Lines that only announce a range are skipped. */
export function readLegacySheet(matrix: unknown[][]): LegacySheet {
  const cell = (row: unknown[], index: number) => String(row[index] ?? "").replace(/\s+/gu, " ").trim();
  const rows: LegacyRow[] = [];
  const empty: LegacyRow[] = [];
  const repeated: number[] = [];
  const unreadable: LegacySheet["unreadable"] = [];
  const taken = new Set<number>();
  matrix.forEach((row, index) => {
    const first = cell(row, 0);
    if (!first || (index === 0 && parseGutRange(first) === null)) return;
    const range = parseGutRange(first);
    if (!range) {
      unreadable.push({ line: index + 1, text: first });
      return;
    }
    const entry = { ...range, artist: cell(row, 1), title: cell(row, 2) };
    if (!entry.artist && !entry.title) {
      empty.push(entry);
      return;
    }
    for (let number = entry.from; number <= entry.to; number += 1) {
      if (taken.has(number)) repeated.push(number);
      taken.add(number);
    }
    rows.push(entry);
  });
  // «GUT200001 - GUT200171» with nothing after it is a heading. A number met nowhere else is a taken code without a name.
  for (const entry of empty) {
    for (let number = entry.from; number <= entry.to; number += 1) {
      if (taken.has(number)) continue;
      taken.add(number);
      rows.push({ from: number, to: number, artist: "", title: "" });
    }
  }
  return { rows, repeated: [...new Set(repeated)], unreadable };
}

export interface LegacyBlock {
  artist: string;
  title: string;
  numbers: number[];
}

/** An album may stand as a range or as many lines in a row: both become one block. */
export function legacyBlocks(rows: LegacyRow[]): LegacyBlock[] {
  const blocks: LegacyBlock[] = [];
  const seen = new Set<number>();
  for (const row of rows) {
    const numbers: number[] = [];
    for (let number = row.from; number <= row.to; number += 1) {
      if (!seen.has(number)) numbers.push(number);
      seen.add(number);
    }
    if (numbers.length === 0) continue;
    const last = blocks[blocks.length - 1];
    if (
      last && row.title &&
      nameKey(last.title) === nameKey(row.title) &&
      nameKey(last.artist) === nameKey(row.artist) &&
      last.numbers[last.numbers.length - 1] === numbers[0]! - 1
    ) {
      last.numbers.push(...numbers);
    } else {
      blocks.push({ artist: row.artist, title: row.title, numbers });
    }
  }
  return blocks;
}

export interface MatchTrack {
  id: string;
  title: string;
  /** Has its code already. */
  coded?: boolean;
}
export interface MatchRelease {
  id: string;
  title: string;
  artist: string;
  tracks: MatchTrack[];
  /** The cabinet: old releases may have no artist written at all. */
  owner?: { id: string; name: string };
}
export interface LegacyMatch {
  block: LegacyBlock;
  release: MatchRelease | null;
  /** Track for each number of the block; empty when nothing is linked. */
  tracks: MatchTrack[];
  issue: string | null;
  /** The release has no stage name; it was recognised by the cabinet. */
  byOwner?: boolean;
}

/**
 * Which cabinet an artist of the sheet belongs to, told by titles: two different titles of one
 * artist found in one cabinet are not a coincidence, a single «Время» may well be.
 */
function artistCabinets(blocks: LegacyBlock[], byTitle: Map<string, MatchRelease[]>, isNameless: (release: MatchRelease) => boolean) {
  const titles = new Map<string, Set<string>>();
  for (const block of blocks) {
    const title = nameKey(block.title);
    for (const release of byTitle.get(title) ?? []) {
      if (!release.owner || (!isNameless(release) && !sharesArtist(block.artist, release.artist))) continue;
      for (const artist of artistKeys(block.artist)) {
        const key = `${artist} ${release.owner.id}`;
        titles.set(key, (titles.get(key) ?? new Set()).add(title));
      }
    }
  }
  return (block: LegacyBlock, release: MatchRelease) =>
    Boolean(release.owner) && artistKeys(block.artist).some((artist) => (titles.get(`${artist} ${release.owner!.id}`)?.size ?? 0) >= 2);
}

/** Finds our release for every block. Anything doubtful is left unlinked, with the reason in `issue`. */
export function matchLegacyBlocks(blocks: LegacyBlock[], releases: MatchRelease[]): LegacyMatch[] {
  const byTitle = new Map<string, MatchRelease[]>();
  const withTrack = new Map<string, MatchRelease[]>();
  const add = (map: Map<string, MatchRelease[]>, key: string, release: MatchRelease) => void (key && map.set(key, [...(map.get(key) ?? []), release]));
  for (const release of releases) {
    add(byTitle, nameKey(release.title), release);
    for (const key of new Set([release.title, ...release.tracks.map((track) => track.title)].map(nameKey))) add(withTrack, key, release);
  }
  const sameBlock = (a: LegacyBlock, b: LegacyBlock) => a !== b && nameKey(a.title) !== "" && nameKey(a.title) === nameKey(b.title) && sharesArtist(a.artist, b.artist);
  const usedTracks = new Set(releases.flatMap((release) => release.tracks.filter((track) => track.coded).map((track) => track.id)));
  /** One code for a release of several tracks: it may be the code of one of them. */
  const byTrack = new Set<LegacyMatch>();
  // A name that the sheet itself uses is a stage name, however much it looks like a passport one.
  const isNameless = (release: MatchRelease) => !release.artist || (isNotStageName(release.artist) && !blocks.some((block) => sharesArtist(block.artist, release.artist)));
  const nameless = new Set(releases.filter(isNameless));
  const inCabinet = artistCabinets(blocks, withTrack, (release) => nameless.has(release));
  const isOf = (block: LegacyBlock, release: MatchRelease) =>
    sharesArtist(block.artist, release.artist) || (nameless.has(release) && (sharesArtist(block.artist, release.owner?.name) || inCabinet(block, release)));

  const matches = blocks.map((block): LegacyMatch => {
    const none = (issue: string | null): LegacyMatch => ({ block, release: null, tracks: [], issue });
    if (!block.title || !block.artist) return none(block.title || block.artist ? "В таблице не указан артист или релиз" : "В таблице пустая строка");
    const twins = blocks.filter((other) => sameBlock(block, other));
    if (twins.length > 0) return none(`Этот релиз есть в таблице ещё раз: ${twins.map((twin) => describeGuts(twin.numbers)).join(", ")}`);
    const titled = byTitle.get(nameKey(block.title)) ?? [];
    const named = titled.filter((release) => sharesArtist(block.artist, release.artist));
    const unnamed = titled.filter((release) => nameless.has(release));
    const found = named.length > 0 ? named : unnamed.filter((release) => isOf(block, release));
    const byOwner = named.length === 0;
    if (found.length > 1) return none(`На сайте ${found.length} таких релиза, выберите нужный`);
    if (found.length === 0) {
      if (unnamed.length > 0) return none(`На сайте есть такой релиз, но псевдоним в нём не записан. ${unnamed.map((release) => (release.artist ? `Артист: ${release.artist}` : `Кабинет: ${release.owner?.name || "без имени"}`)).join("; ")}`);
      return none(titled.length > 0 ? `На сайте релиз с таким названием у другого артиста: ${titled[0]!.artist}` : null);
    }
    const release = found[0]!;
    if (release.tracks.length !== block.numbers.length) {
      const uneven = none(`Кодов ${block.numbers.length}, а треков в релизе на сайте ${release.tracks.length}`);
      if (block.numbers.length === 1) byTrack.add(uneven);
      return uneven;
    }
    if (release.tracks.some((track) => usedTracks.has(track.id))) return none("Код этого релиза на сайте уже занят другой строкой");
    release.tracks.forEach((track) => usedTracks.add(track.id));
    return { block, release, tracks: release.tracks, issue: null, ...(byOwner ? { byOwner } : {}) };
  });

  // Albums and singles with a second version, whose tracks stand line by line under their own names.
  return matches.map((match) => {
    if (match.release || (match.issue && !byTrack.has(match)) || match.block.numbers.length !== 1) return match;
    const title = nameKey(match.block.title);
    const all = (withTrack.get(title) ?? [])
      .filter((release) => release.tracks.length > 1 && isOf(match.block, release))
      .flatMap((release) => release.tracks.filter((track) => !usedTracks.has(track.id) && nameKey(track.title) === title).map((track) => ({ release, track })));
    const titled = all.filter((hit) => nameKey(hit.release.title) === title);
    const hits = titled.length > 0 ? titled : all;
    if (hits.length !== 1) return match;
    const { release, track } = hits[0]!;
    usedTracks.add(track.id);
    return { block: match.block, release, tracks: [track], issue: null, ...(sharesArtist(match.block.artist, release.artist) ? {} : { byOwner: true }) };
  });
}

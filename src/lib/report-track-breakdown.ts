import { reportDateIso, reportDateLabel, usageTypeLabel } from "@/lib/report-line-amounts";

/** Release → its tracks → where and when each was played. Shared by the wallet, Excel and the statement. */

type BreakdownItem = {
  platformName?: string | null;
  upc?: string | null;
  isrc?: string | null;
  releaseTitle?: string | null;
  albumTitle?: string | null;
  artistName?: string | null;
  usageType?: string | null;
  usagePeriod?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  quantity?: number | null;
  streams?: number | null;
  amount: number;
  authorAmount?: number | null;
  relatedAmount?: number | null;
};

type Sums = { count: number; amount: number; author: number | null; related: number | null };
export type BreakdownLine = Sums & { key: string; platform: string | null; usage: string | null; from: string | null; to: string | null; period: string };
export type BreakdownTrack<T> = Sums & { key: string; title: string; artist: string; isrc: string; lines: BreakdownLine[]; items: T[] };
export type BreakdownRelease<T> = Sums & { key: string; title: string; artist: string; upc: string; tracks: BreakdownTrack<T>[] };

const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const cents = (value: number) => Math.round(value * 100) / 100;
const text = (value: string | null | undefined) => String(value ?? "").trim();
const fold = (value: string) => value.toLocaleLowerCase("ru-RU").replace(/\s+/gu, " ");

/** «Октябрь 2025», «3 квартал 2025», otherwise the dates themselves. */
export function reportPeriodLabel(from: string | null | undefined, to: string | null | undefined, fallback?: string | null): string {
  const start = reportDateIso(from);
  const end = reportDateIso(to);
  if (!start || !end) return [from, to].map(reportDateLabel).filter(Boolean).join(" – ") || reportDateLabel(fallback) || "Период не указан";
  const [year, month, day] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  const whole = day === 1 && year === endYear && endDay === new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
  if (whole && month === endMonth) return `${MONTHS[month - 1]} ${year}`;
  if (whole && month === 1 && endMonth === 12) return `${year} год`;
  if (whole && month % 3 === 1 && endMonth === month + 2) return `${(month + 2) / 3} квартал ${year}`;
  return start === end ? reportDateLabel(start) : `${reportDateLabel(start)} – ${reportDateLabel(end)}`;
}

const emptySums = (): Sums => ({ count: 0, amount: 0, author: null, related: null });
const addPart = (sum: number | null, value: number | null | undefined) => (value === null || value === undefined ? sum : cents((sum ?? 0) + value));
function add(sums: Sums, item: BreakdownItem) {
  const count = item.quantity ?? item.streams ?? 0;
  sums.count += Number.isFinite(count) ? count : 0;
  sums.amount = cents(sums.amount + item.amount);
  sums.author = addPart(sums.author, item.authorAmount);
  sums.related = addPart(sums.related, item.relatedAmount);
}
const byMoney = (a: Sums, b: Sums) => b.amount - a.amount || b.count - a.count;

export function breakdownByTracks<T extends BreakdownItem>(items: T[]): BreakdownRelease<T>[] {
  const releases = new Map<string, BreakdownRelease<T>>();
  for (const item of items) {
    const title = text(item.releaseTitle) || text(item.albumTitle) || "Без названия";
    const artist = text(item.artistName);
    const releaseKey = text(item.upc) || fold(`${text(item.albumTitle) || title}|${artist}`);
    let release = releases.get(releaseKey);
    if (!release) releases.set(releaseKey, (release = { ...emptySums(), key: releaseKey, title: "", artist, upc: text(item.upc), tracks: [] }));
    // A single has no release name of its own; an album's line may lack it when the track is named like the album.
    release.title ||= text(item.albumTitle);
    add(release, item);

    const trackKey = `${fold(title)}|${text(item.isrc)}`;
    let track = release.tracks.find((entry) => entry.key === trackKey);
    if (!track) release.tracks.push((track = { ...emptySums(), key: trackKey, title, artist, isrc: text(item.isrc), lines: [], items: [] }));
    track.items.push(item);
    add(track, item);

    const platform = text(item.platformName);
    const from = reportDateIso(item.periodStart);
    const to = reportDateIso(item.periodEnd);
    const period = reportPeriodLabel(item.periodStart, item.periodEnd, item.usagePeriod);
    const usage = usageTypeLabel(item.usageType);
    const lineKey = [period, platform, usage].join("|");
    let line = track.lines.find((entry) => entry.key === lineKey);
    if (!line) track.lines.push((line = { ...emptySums(), key: lineKey, platform: platform && platform !== "Без площадки" ? platform : null, usage, from, to, period }));
    add(line, item);
  }
  for (const release of releases.values()) {
    release.title ||= release.tracks.length === 1 ? release.tracks[0].title : [...release.tracks].sort(byMoney)[0].title;
    release.tracks.sort(byMoney);
    for (const track of release.tracks) {
      const day = (value: string | null | undefined) => reportDateIso(value) ?? "";
      track.items.sort((a, b) => day(a.periodEnd).localeCompare(day(b.periodEnd)) || day(a.periodStart).localeCompare(day(b.periodStart)) || text(a.platformName).localeCompare(text(b.platformName), "ru"));
      track.lines.sort((a, b) => (a.to ?? "").localeCompare(b.to ?? "") || (a.from ?? "").localeCompare(b.from ?? "") || byMoney(a, b));
    }
  }
  return [...releases.values()].sort(byMoney);
}

/** The lines of a track under the month they belong to, in order. */
export function linesByPeriod(lines: BreakdownLine[]): Array<{ period: string; count: number; amount: number; lines: BreakdownLine[] }> {
  const periods = new Map<string, { period: string; count: number; amount: number; lines: BreakdownLine[] }>();
  for (const line of lines) {
    const entry = periods.get(line.period) ?? { period: line.period, count: 0, amount: 0, lines: [] };
    entry.lines.push(line);
    entry.count += line.count;
    entry.amount = cents(entry.amount + line.amount);
    periods.set(line.period, entry);
  }
  return [...periods.values()];
}

export function tracksWord(count: number): string {
  const tens = count % 100;
  const ones = count % 10;
  return `${count} ${tens > 10 && tens < 20 ? "треков" : ones === 1 ? "трек" : ones > 1 && ones < 5 ? "трека" : "треков"}`;
}

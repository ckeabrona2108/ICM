/**
 * Pure helpers that turn dated rows into metric values with real "reached at" dates.
 * Months and weeks are counted only once they are over (the current one is still running).
 */
import type { MetricValue } from "./types";

export interface DayPoint {
  day: Date;
  streams: number;
}

const DAY_MS = 86_400_000;

export function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function monthEnd(key: string): Date {
  const [year, month] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month, 1) - 1);
}

function previousMonthKey(key: string): string {
  const [year, month] = key.split("-").map(Number);
  return monthKey(new Date(Date.UTC(year, month - 2, 1)));
}

/** Monday 00:00 UTC of the ISO week holding `date`. */
export function weekStart(date: Date): Date {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - weekday * DAY_MS);
}

/** Metric whose value counts dated items: the n-th item's date is when n was reached. */
export function countMetric(dates: Date[]): MetricValue {
  const sorted = [...dates].sort((a, b) => a.getTime() - b.getTime());
  return { value: sorted.length, reachedAt: (target) => sorted[Math.ceil(target) - 1] ?? null };
}

/** Running total over dated amounts; reachedAt = the day the total first got to the target. */
export function cumulativeMetric(points: Array<{ at: Date; amount: number }>): MetricValue {
  const sorted = [...points].sort((a, b) => a.at.getTime() - b.at.getTime());
  const total = sorted.reduce((sum, point) => sum + point.amount, 0);
  return {
    value: total,
    reachedAt: (target) => {
      let running = 0;
      for (const point of sorted) {
        running += point.amount;
        if (running >= target) return point.at;
      }
      return null;
    }
  };
}

/** Best single period: value = the maximum; reachedAt = end of the first period at or over target. */
export function bestPeriodMetric(periods: Array<{ end: Date; value: number }>): MetricValue {
  const sorted = [...periods].sort((a, b) => a.end.getTime() - b.end.getTime());
  return {
    value: sorted.reduce((max, period) => Math.max(max, period.value), 0),
    reachedAt: (target) => sorted.find((period) => period.value >= target)?.end ?? null
  };
}

/** Yes/no metric with the date it first became true, when that date is known. */
export function flagMetric(yes: boolean, at: Date | null = null): MetricValue {
  return { value: yes ? 1 : 0, reachedAt: () => (yes ? at : null) };
}

export function completedMonths(days: DayPoint[], now: Date): Array<{ key: string; streams: number }> {
  const current = monthKey(now);
  const totals = new Map<string, number>();
  for (const point of days) {
    const key = monthKey(point.day);
    if (key >= current) continue;
    totals.set(key, (totals.get(key) ?? 0) + point.streams);
  }
  return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, streams]) => ({ key, streams }));
}

export function completedWeeks(days: DayPoint[], now: Date): Array<{ start: Date; end: Date; streams: number }> {
  const current = weekStart(now).getTime();
  const totals = new Map<number, number>();
  for (const point of days) {
    const start = weekStart(point.day).getTime();
    if (start >= current) continue;
    totals.set(start, (totals.get(start) ?? 0) + point.streams);
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a - b)
    .map(([start, streams]) => ({ start: new Date(start), end: new Date(start + 7 * DAY_MS - 1), streams }));
}

/** Month-over-month ratio of at least `ratio` with the previous month at or over `minPrevious`. */
export function monthGrowthMetric(months: Array<{ key: string; streams: number }>, ratio: number, minPrevious: number): MetricValue {
  const byKey = new Map(months.map((month) => [month.key, month.streams]));
  let first: Date | null = null;
  for (const month of months) {
    const previous = byKey.get(previousMonthKey(month.key));
    if (previous === undefined || previous < minPrevious) continue;
    if (month.streams >= previous * ratio) {
      first = monthEnd(month.key);
      break;
    }
  }
  return { value: first ? 1 : 0, reachedAt: () => first };
}

/**
 * Longest run of consecutive calendar months where each month grew over the one before and every month
 * of the run (including the starting one) is at least `minimum`. Value = number of growth steps.
 */
export function growthStreakMetric(months: Array<{ key: string; streams: number }>, minimum: number): MetricValue {
  const byKey = new Map(months.map((month) => [month.key, month.streams]));
  let best = 0;
  const firstReach = new Map<number, Date>();
  let run = 0;
  for (const month of months) {
    const previous = byKey.get(previousMonthKey(month.key));
    if (previous !== undefined && previous >= minimum && month.streams >= minimum && month.streams > previous) run += 1;
    else run = 0;
    if (run > best) best = run;
    if (run > 0 && !firstReach.has(run)) firstReach.set(run, monthEnd(month.key));
  }
  return { value: best, reachedAt: (target) => firstReach.get(Math.ceil(target)) ?? null };
}

/** A completed week of at least `minimum` that beats every earlier week with data. */
export function weekRecordMetric(weeks: Array<{ end: Date; streams: number }>, minimum: number): MetricValue {
  let best = -1;
  let first: Date | null = null;
  for (const week of weeks) {
    if (best >= 0 && week.streams >= minimum && week.streams > best) {
      first = week.end;
      break;
    }
    best = Math.max(best, week.streams);
  }
  return { value: first ? 1 : 0, reachedAt: () => first };
}

/** Longest gap in days between two consecutive release dates (the later release is the comeback). */
export function maxGapMetric(dates: Date[]): MetricValue {
  const sorted = [...dates].sort((a, b) => a.getTime() - b.getTime());
  let best = 0;
  const reaches: Array<{ gap: number; at: Date }> = [];
  for (let index = 1; index < sorted.length; index += 1) {
    const gap = Math.floor((sorted[index].getTime() - sorted[index - 1].getTime()) / DAY_MS);
    best = Math.max(best, gap);
    reaches.push({ gap, at: sorted[index] });
  }
  return { value: best, reachedAt: (target) => reaches.find((reach) => reach.gap >= target)?.at ?? null };
}

/** Most items within one calendar month. */
export function maxInMonthMetric(dates: Date[]): MetricValue {
  const counts = new Map<string, Date[]>();
  for (const date of [...dates].sort((a, b) => a.getTime() - b.getTime())) {
    const key = monthKey(date);
    counts.set(key, [...(counts.get(key) ?? []), date]);
  }
  const value = Math.max(0, ...[...counts.values()].map((items) => items.length));
  return {
    value,
    reachedAt: (target) => {
      const hits = [...counts.values()].filter((items) => items.length >= target).map((items) => items[Math.ceil(target) - 1]);
      return hits.sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    }
  };
}

function quarterIndex(date: Date): number {
  return date.getUTCFullYear() * 4 + Math.floor(date.getUTCMonth() / 3);
}

/** Longest run of consecutive calendar quarters with at least one dated item each. */
export function quarterStreakMetric(dates: Date[]): MetricValue {
  const firstInQuarter = new Map<number, Date>();
  for (const date of [...dates].sort((a, b) => a.getTime() - b.getTime())) {
    const index = quarterIndex(date);
    if (!firstInQuarter.has(index)) firstInQuarter.set(index, date);
  }
  const quarters = [...firstInQuarter.keys()].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  const reach = new Map<number, Date>();
  for (let index = 0; index < quarters.length; index += 1) {
    run = index > 0 && quarters[index] === quarters[index - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    if (!reach.has(run)) reach.set(run, firstInQuarter.get(quarters[index])!);
  }
  return { value: best, reachedAt: (target) => reach.get(Math.ceil(target)) ?? null };
}

/** Longest run of consecutive `true` flags in date order. */
export function streakMetric(items: Array<{ at: Date; ok: boolean }>): MetricValue {
  const sorted = [...items].sort((a, b) => a.at.getTime() - b.at.getTime());
  let best = 0;
  let run = 0;
  const reach = new Map<number, Date>();
  for (const item of sorted) {
    run = item.ok ? run + 1 : 0;
    best = Math.max(best, run);
    if (run > 0 && !reach.has(run)) reach.set(run, item.at);
  }
  return { value: best, reachedAt: (target) => reach.get(Math.ceil(target)) ?? null };
}

export function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY_MS));
}

/** Tenure in days; reachedAt(target) = start + target days (a real, computable date). */
export function tenureMetric(start: Date | null, now: Date): MetricValue | null {
  if (!start) return null;
  return { value: daysBetween(start, now), reachedAt: (target) => new Date(start.getTime() + target * DAY_MS) };
}

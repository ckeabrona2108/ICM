import { getMoscowDateKey } from "@/lib/smart-link-release-date";

/**
 * A release has two dates: `date`, the day it first came out anywhere, and `startDate`, the day it goes
 * live on the stores through us. For a restored release the first one can be years back while the start
 * is still ahead, so "is it out" is always asked about the later of the two.
 */
export interface ReleaseDates {
  date: Date;
  startDate: Date | null;
}

export function releaseLiveDate(release: ReleaseDates): Date {
  const start = release.startDate;
  return start && !Number.isNaN(start.getTime()) && start.getTime() > release.date.getTime() ? start : release.date;
}

export function isReleaseLive(release: ReleaseDates, now: Date = new Date()): boolean {
  return releaseLiveDate(release).getTime() <= now.getTime();
}

/**
 * For the search of store links and its notices: the start while it is ahead, then the release's own date.
 * The smart link page itself goes by the release date only (the owner's decision, 2026-12-26).
 */
export function releaseDayForLink(release: ReleaseDates, now: Date = new Date()): string {
  const live = releaseLiveDate(release).toISOString().slice(0, 10);
  return live > getMoscowDateKey(now) ? live : release.date.toISOString().slice(0, 10);
}

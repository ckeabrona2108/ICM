/**
 * The artist gave a release date that has already passed: the release came out before and is being put
 * back. The start and the preorder cannot be in the past, so empty or past ones move to the first day
 * moderation surely makes; the rights year follows the release unless the artist typed their own.
 */
export function restoredReleaseDates(
  releaseDate: string,
  current: { startDate: string; preorderDate: string; rightsYear: string },
  firstSafeDay: Date,
  now: Date = new Date()
): { startDate?: string; preorderDate?: string; rightsYear?: string } {
  const today = new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(releaseDate) || releaseDate >= today) return {};
  const ahead = (value: string) => /^\d{4}-\d{2}-\d{2}$/u.test(value) && value >= today;
  const startDate = ahead(current.startDate) ? current.startDate : firstSafeDay.toISOString().slice(0, 10);
  const preorderDate = ahead(current.preorderDate) && current.preorderDate <= startDate ? current.preorderDate : startDate;
  const year = current.rightsYear.trim();
  return {
    startDate,
    preorderDate,
    ...(!year || year === String(now.getUTCFullYear()) ? { rightsYear: releaseDate.slice(0, 4) } : {})
  };
}

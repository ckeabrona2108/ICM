/**
 * When a release was created. New releases carry an exact mark; older ones do not, so the date is
 * worked out from what is left: upload times inside file names, the first sending to moderation.
 */
export type ReleaseCreatedAt = {
  date: Date;
  /** exact: recorded; about: worked out from traces; before: only an upper bound (the release date). */
  precision: "exact" | "about" | "before";
};

const EARLIEST = Date.UTC(2020, 0, 1);

/** Stored files are named `<folder>/<ms timestamp>-<name>`; returns the earliest plausible one. */
export function earliestUploadStamp(sources: unknown[], now: Date = new Date()): Date | null {
  let earliest: number | null = null;
  for (const source of sources) {
    if (!source) continue;
    const text = typeof source === "string" ? source : JSON.stringify(source);
    for (const match of text.matchAll(/(?:\/|%2F)(1\d{12})[-_.]/giu)) {
      const time = Number(match[1]);
      if (time < EARLIEST || time > now.getTime()) continue;
      if (earliest === null || time < earliest) earliest = time;
    }
  }
  return earliest === null ? null : new Date(earliest);
}

export function resolveReleaseCreatedAt(params: {
  recorded: Date | null;
  sentAt?: Array<Date | null | undefined>;
  files: unknown[];
  releaseDates: Array<Date | null | undefined>;
  now?: Date;
}): ReleaseCreatedAt | null {
  if (params.recorded) return { date: params.recorded, precision: "exact" };
  const now = params.now ?? new Date();
  const earliest = (dates: Array<Date | null | undefined>) =>
    dates
      .filter((date): date is Date => Boolean(date) && date!.getTime() >= EARLIEST && date!.getTime() <= now.getTime())
      .sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  const about = earliest([earliestUploadStamp(params.files, now), ...(params.sentAt ?? [])]);
  if (about) return { date: about, precision: "about" };
  const before = earliest(params.releaseDates);
  return before ? { date: before, precision: "before" } : null;
}

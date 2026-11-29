/**
 * ISRC is the code of one recording (12 characters: country, registrant, year, number), e.g.
 * RUAGT2332748 or RU-AGT-23-32748. Zvonko assigns it on delivery, the admin enters it on approval
 * or fills it from Zvonko's catalog export. Tracks are matched to reports and royalties by it.
 */
import type { PrismaClient } from "@prisma/client";

export const ISRC_PATTERN = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/u;

/** "ru-agt-23-32748 " → "RUAGT2332748"; anything that is not an ISRC stays as typed, uppercased. */
export function normalizeIsrc(value: unknown): string {
  return String(value ?? "")
    .replace(/[\s\-‐-―_.]/gu, "")
    .toUpperCase();
}

export function isValidIsrc(value: unknown): boolean {
  return ISRC_PATTERN.test(normalizeIsrc(value));
}

/** The stored ISRC when it is a real code; "", ".", "1" and other junk count as empty. */
export function readValidIsrc(value: unknown): string | null {
  const normalized = normalizeIsrc(value);
  return ISRC_PATTERN.test(normalized) ? normalized : null;
}

/** ISRC codes pasted as one block (a column copied from Zvonko or Excel), in their order. */
export function parseIsrcPaste(text: string): string[] {
  const tokens = String(text ?? "")
    .toUpperCase()
    .split(/[\s,;|\t]+/u)
    .map((token) => token.replace(/[^A-Z0-9-]/gu, ""))
    .filter(Boolean);
  const codes: string[] = [];
  for (const token of tokens) {
    const normalized = normalizeIsrc(token);
    if (ISRC_PATTERN.test(normalized)) codes.push(normalized);
  }
  if (codes.length > 0) return codes;
  // "RU-AGT-23-32748" split by spaces ("RU AGT 23 32748") still reads as one code per line.
  return String(text ?? "")
    .split(/\r?\n/u)
    .map(normalizeIsrc)
    .filter((code) => ISRC_PATTERN.test(code));
}

export type TrackIsrcEntry = { trackId: string; isrc: string };

export type TrackIsrcCheck =
  | { ok: true; entries: TrackIsrcEntry[] }
  | { ok: false; error: string; trackId?: string };

/**
 * Checks the codes an admin entered for a release's tracks: the format, one code per track, and
 * that no track of another artist already has it. Empty fields are allowed (filled later).
 */
export async function checkReleaseTrackIsrcs(params: {
  prisma: PrismaClient;
  releaseId: string;
  input: unknown;
}): Promise<TrackIsrcCheck> {
  const raw = params.input && typeof params.input === "object" && !Array.isArray(params.input)
    ? (params.input as Record<string, unknown>)
    : {};
  const release = await params.prisma.release.findUnique({
    where: { id: params.releaseId },
    select: { userId: true, track: { select: { id: true, title: true, index: true } } }
  });
  if (!release) return { ok: false, error: "Релиз не найден." };

  const tracksById = new Map(release.track.map((track) => [track.id, track]));
  const entries: TrackIsrcEntry[] = [];
  const seen = new Map<string, string>();
  for (const [trackId, value] of Object.entries(raw)) {
    const track = tracksById.get(trackId);
    if (!track) continue;
    const isrc = normalizeIsrc(value);
    if (!isrc) continue;
    if (!ISRC_PATTERN.test(isrc)) {
      return {
        ok: false,
        trackId,
        error: `ISRC трека «${track.title}» записан неверно: нужно 12 знаков, например RUAGT2332748.`
      };
    }
    const otherTrack = seen.get(isrc);
    if (otherTrack) {
      return { ok: false, trackId, error: `ISRC ${isrc} указан у двух треков релиза.` };
    }
    seen.set(isrc, trackId);
    entries.push({ trackId, isrc });
  }

  if (entries.length > 0) {
    // The same artist's copy of a release carries the same codes; another artist's track must not.
    const taken = await params.prisma.track.findFirst({
      where: {
        isrc: { in: entries.map((entry) => entry.isrc), mode: "insensitive" },
        releaseId: { not: params.releaseId },
        release: { userId: { not: release.userId } }
      },
      select: { isrc: true, title: true, release: { select: { title: true } } }
    });
    if (taken) {
      return {
        ok: false,
        error: `ISRC ${normalizeIsrc(taken.isrc)} уже стоит у трека «${taken.title}» в релизе «${taken.release.title}» другого артиста.`
      };
    }
  }

  return { ok: true, entries };
}

/** Writes checked codes to the tracks; returns how many changed. */
export async function saveReleaseTrackIsrcs(params: {
  prisma: PrismaClient;
  releaseId: string;
  entries: TrackIsrcEntry[];
}): Promise<number> {
  if (params.entries.length === 0) return 0;
  const current = await params.prisma.track.findMany({
    where: { releaseId: params.releaseId, id: { in: params.entries.map((entry) => entry.trackId) } },
    select: { id: true, isrc: true }
  });
  const currentById = new Map(current.map((track) => [track.id, normalizeIsrc(track.isrc)]));
  const changed = params.entries.filter((entry) => currentById.has(entry.trackId) && currentById.get(entry.trackId) !== entry.isrc);
  if (changed.length === 0) return 0;
  await params.prisma.$transaction(
    changed.map((entry) =>
      params.prisma.track.update({ where: { id: entry.trackId }, data: { isrc: entry.isrc } })
    )
  );
  return changed.length;
}

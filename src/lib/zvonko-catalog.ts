/**
 * Zvonko's catalog export ("Ваша музыка" → выгрузка, one row per track: upc, isrc, track_name, …)
 * checked against our releases. It answers three questions at once:
 *  - which of our tracks have no ISRC yet and can take Zvonko's (filled on "Дописать");
 *  - which approved releases of ours are not in Zvonko's catalog (did not reach the distributor);
 *  - which Zvonko releases we do not have (older releases from before the cabinet, or other UPCs).
 * Reading and matching write nothing; only applying the ISRC list changes tracks.
 */
import type { PrismaClient } from "@prisma/client";
import * as XLSX from "xlsx";

import { createAdminLog } from "@/lib/admin-log-service";
import { getReleaseDeletionState } from "@/lib/release-deletion-state";
import { ISRC_PATTERN, normalizeIsrc, readValidIsrc } from "@/lib/track-isrc";

export interface ZvonkoCatalogRow {
  rowNumber: number;
  upc: string;
  isrc: string;
  trackTitle: string;
  albumTitle: string;
  artist: string;
  releaseDate: string | null;
}

export interface CatalogDbTrack {
  id: string;
  title: string;
  subtitle: string | null;
  isrc: string | null;
  index: number;
}

export interface CatalogDbRelease {
  id: string;
  title: string;
  performer: string | null;
  upc: string | null;
  status: string;
  userId: string;
  date: Date | string | null;
  hidden: boolean;
  tracks: CatalogDbTrack[];
}

export type CatalogTrackOutcome = "fill" | "same" | "conflict" | "taken";

export interface CatalogTrackMatch {
  rowNumber: number;
  upc: string;
  isrc: string;
  zvonkoTitle: string;
  releaseId: string;
  releaseTitle: string;
  artist: string;
  trackId: string;
  trackTitle: string;
  currentIsrc: string | null;
  outcome: CatalogTrackOutcome;
  /** For "taken": the track that already has this ISRC. */
  takenBy?: string;
}

export interface CatalogUnmatchedTrack {
  rowNumber: number;
  upc: string;
  isrc: string;
  zvonkoTitle: string;
  releaseId: string;
  releaseTitle: string;
  artist: string;
  ourTracks: string[];
}

export interface CatalogMissingRelease {
  releaseId: string;
  title: string;
  artist: string;
  upc: string | null;
  date: string | null;
}

export interface CatalogForeignRelease {
  upc: string;
  title: string;
  artist: string;
  tracks: number;
  isrcs: string[];
  releaseDate: string | null;
  /** Our release with the same title under another UPC, worth a look. */
  similar: Array<{ releaseId: string; upc: string | null; title: string }>;
  /** An artist asked to transfer this UPC to us (catalog transfer request). */
  transfer?: { requestId: string; userId: string; userName: string } | null;
}

export interface ZvonkoCatalogReport {
  fileRows: number;
  fileReleases: number;
  /** Every UPC of the file, without leading zeros. */
  fileUpcs: string[];
  tracks: CatalogTrackMatch[];
  unmatchedTracks: CatalogUnmatchedTrack[];
  /** Our approved releases with a UPC that Zvonko's catalog does not list. */
  notInZvonko: CatalogMissingRelease[];
  /** Our approved releases without a UPC at all. */
  withoutUpc: CatalogMissingRelease[];
  notInOurs: CatalogForeignRelease[];
  totals: {
    fill: number;
    same: number;
    conflict: number;
    taken: number;
    unmatchedTracks: number;
    notInZvonko: number;
    withoutUpc: number;
    notInOurs: number;
    approvedTracks: number;
    approvedTracksWithIsrcAfter: number;
  };
}

const HEADER_ALIASES: Record<keyof Omit<ZvonkoCatalogRow, "rowNumber">, string[]> = {
  upc: ["upc", "upc код", "код upc", "штрихкод", "ean", "barcode"],
  isrc: ["isrc", "код isrc", "track isrc"],
  trackTitle: ["track_name", "track name", "track title", "название трека", "трек", "название"],
  albumTitle: ["album_name", "album name", "album", "альбом", "релиз", "название релиза"],
  artist: ["artist_name", "artist name", "artist", "артист", "исполнитель"],
  releaseDate: ["release_date", "release date", "дата релиза", "sales_start_date", "дата"]
};

function normalizeHeader(value: unknown): string {
  return String(value ?? "")
    .replace(/﻿/gu, "")
    .trim()
    .toLowerCase()
    .replace(/ё/gu, "е")
    .replace(/\s+/gu, " ");
}

export function normalizeCatalogUpc(value: unknown): string {
  return String(value ?? "").replace(/\D/gu, "").replace(/^0+/u, "");
}

/** Titles compared without case, punctuation and spaces: «Кто сказал?» = «кто сказал». */
export function catalogTitleKey(value: unknown): string {
  // NFKC first: some titles store «й» as «и» + a combining breve, which would not match.
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ё/gu, "е")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function excelSerialToDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const number = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (Number.isFinite(number) && number > 30_000 && number < 80_000) {
    return new Date(Math.round((number - 25_569) * 86_400_000)).toISOString().slice(0, 10);
  }
  const text = String(value ?? "").trim();
  return text || null;
}

/** Reads the export (xlsx, xls or csv). Throws a readable error when the needed columns are missing. */
export function parseZvonkoCatalogFile(buffer: ArrayBuffer | Buffer): ZvonkoCatalogRow[] {
  const workbook = XLSX.read(buffer, { type: buffer instanceof ArrayBuffer ? "array" : "buffer" });
  const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
  if (!sheet) throw new Error("В файле нет листов.");
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true });
  const headerIndex = matrix.findIndex((row) => row.some((cell) => normalizeHeader(cell) === "isrc"));
  if (headerIndex < 0) throw new Error("Не нашли колонку ISRC. Нужна выгрузка каталога Звонко (Ваша музыка → выгрузка).");
  const headers = matrix[headerIndex].map(normalizeHeader);
  const column = (key: keyof typeof HEADER_ALIASES) => {
    for (const alias of HEADER_ALIASES[key]) {
      const index = headers.indexOf(alias);
      if (index >= 0) return index;
    }
    return -1;
  };
  const columns = {
    upc: column("upc"),
    isrc: column("isrc"),
    trackTitle: column("trackTitle"),
    albumTitle: column("albumTitle"),
    artist: column("artist"),
    releaseDate: column("releaseDate")
  };
  if (columns.upc < 0) throw new Error("Не нашли колонку UPC.");
  if (columns.trackTitle < 0) throw new Error("Не нашли колонку с названием трека (track_name).");

  const rows: ZvonkoCatalogRow[] = [];
  const seen = new Set<string>();
  for (let index = headerIndex + 1; index < matrix.length; index += 1) {
    const cells = matrix[index];
    const read = (position: number) => (position >= 0 ? String(cells[position] ?? "").trim() : "");
    const upc = normalizeCatalogUpc(read(columns.upc));
    const isrc = normalizeIsrc(read(columns.isrc));
    if (!upc && !isrc) continue;
    // The same track can be listed once per delivery contract (Russia / the rest of the world).
    const key = `${upc}|${isrc}|${catalogTitleKey(read(columns.trackTitle))}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      rowNumber: index + 1,
      upc,
      isrc,
      trackTitle: read(columns.trackTitle),
      albumTitle: read(columns.albumTitle),
      artist: read(columns.artist),
      releaseDate: columns.releaseDate >= 0 ? excelSerialToDate(cells[columns.releaseDate]) : null
    });
  }
  return rows;
}

function toDateText(value: Date | string | null): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function pickRelease(candidates: CatalogDbRelease[]): CatalogDbRelease | null {
  const visible = candidates.filter((release) => !release.hidden);
  return (
    visible.find((release) => release.status === "approved") ??
    visible[0] ??
    candidates.find((release) => release.status === "approved") ??
    candidates[0] ??
    null
  );
}

/**
 * Pairs Zvonko's rows of one UPC with our tracks: by ISRC, by title (with the subtitle, so
 * «Целовать» + «Speed Up» finds «Целовать (Speed Up)»), by a title one contains, and a single
 * track with a single row. Never by position: the export has no track numbers.
 */
export function pairCatalogRowsWithTracks(
  rows: ZvonkoCatalogRow[],
  tracks: CatalogDbTrack[]
): Array<CatalogDbTrack | null> {
  const result: Array<CatalogDbTrack | null> = rows.map(() => null);
  const used = new Set<string>();
  const assign = (predicate: (row: ZvonkoCatalogRow, track: CatalogDbTrack) => boolean, uniqueOnly = false) => {
    rows.forEach((row, index) => {
      if (result[index]) return;
      const candidates = tracks.filter((track) => !used.has(track.id) && predicate(row, track));
      if (candidates.length === 0 || (uniqueOnly && candidates.length > 1)) return;
      result[index] = candidates[0];
      used.add(candidates[0].id);
    });
  };
  const fullTitle = (track: CatalogDbTrack) => catalogTitleKey(`${track.title} ${track.subtitle ?? ""}`);

  assign((row, track) => Boolean(row.isrc) && readValidIsrc(track.isrc) === row.isrc);
  // Exact full title first, so «Целовать (Speed Up)» takes the Speed Up track and «Целовать» the plain one.
  assign((row, track) => catalogTitleKey(row.trackTitle) !== "" && fullTitle(track) === catalogTitleKey(row.trackTitle));
  assign((row, track) => catalogTitleKey(row.trackTitle) !== "" && catalogTitleKey(track.title) === catalogTitleKey(row.trackTitle));
  assign((row, track) => {
    const a = catalogTitleKey(row.trackTitle);
    const b = catalogTitleKey(track.title);
    if (a.length < 3 || b.length < 3) return false;
    return a.includes(b) || b.includes(a);
  }, true);
  if (rows.length === 1 && tracks.length === 1 && !result[0]) {
    const [track] = tracks;
    const ownIsrc = readValidIsrc(track.isrc);
    if (!ownIsrc || ownIsrc === rows[0].isrc) result[0] = track;
  }
  return result;
}

export function buildZvonkoCatalogReport(params: {
  rows: ZvonkoCatalogRow[];
  releases: CatalogDbRelease[];
}): ZvonkoCatalogReport {
  const { rows, releases } = params;
  const releasesByUpc = new Map<string, CatalogDbRelease[]>();
  for (const release of releases) {
    const upc = normalizeCatalogUpc(release.upc);
    if (!upc) continue;
    const list = releasesByUpc.get(upc) ?? [];
    list.push(release);
    releasesByUpc.set(upc, list);
  }
  const releasesByTitle = new Map<string, CatalogDbRelease[]>();
  for (const release of releases) {
    if (release.hidden) continue;
    const key = catalogTitleKey(release.title);
    if (!key) continue;
    const list = releasesByTitle.get(key) ?? [];
    list.push(release);
    releasesByTitle.set(key, list);
  }
  // Which track already holds an ISRC, so a code is never put on a second recording.
  const isrcOwners = new Map<string, { trackId: string; releaseId: string; userId: string; label: string }>();
  for (const release of releases) {
    for (const track of release.tracks) {
      const isrc = readValidIsrc(track.isrc);
      if (isrc && !isrcOwners.has(isrc)) {
        isrcOwners.set(isrc, {
          trackId: track.id,
          releaseId: release.id,
          userId: release.userId,
          label: `«${track.title}» (${release.performer ?? "—"} — ${release.title})`
        });
      }
    }
  }

  const rowsByUpc = new Map<string, ZvonkoCatalogRow[]>();
  for (const row of rows) {
    if (!row.upc) continue;
    const list = rowsByUpc.get(row.upc) ?? [];
    list.push(row);
    rowsByUpc.set(row.upc, list);
  }

  const tracks: CatalogTrackMatch[] = [];
  const unmatchedTracks: CatalogUnmatchedTrack[] = [];
  const notInOurs: CatalogForeignRelease[] = [];
  const filledTrackIds = new Set<string>();
  // A single and the album it is on share the recording's ISRC: fine within one artist.
  const plannedIsrcs = new Map<string, { trackId: string; userId: string }>();

  for (const [upc, upcRows] of rowsByUpc) {
    const release = pickRelease(releasesByUpc.get(upc) ?? []);
    if (!release) {
      const first = upcRows[0];
      notInOurs.push({
        upc,
        title: first.albumTitle || first.trackTitle,
        artist: first.artist,
        tracks: upcRows.length,
        isrcs: upcRows.map((row) => row.isrc).filter(Boolean),
        releaseDate: first.releaseDate,
        similar: (releasesByTitle.get(catalogTitleKey(first.albumTitle || first.trackTitle)) ?? []).map((item) => ({
          releaseId: item.id,
          upc: item.upc,
          title: `${item.performer ?? "—"} — ${item.title}`
        }))
      });
      continue;
    }

    const paired = pairCatalogRowsWithTracks(upcRows, release.tracks);
    upcRows.forEach((row, index) => {
      const track = paired[index];
      if (!track) {
        unmatchedTracks.push({
          rowNumber: row.rowNumber,
          upc,
          isrc: row.isrc,
          zvonkoTitle: row.trackTitle,
          releaseId: release.id,
          releaseTitle: release.title,
          artist: release.performer ?? row.artist,
          ourTracks: release.tracks.map((item) => [item.title, item.subtitle].filter(Boolean).join(" · "))
        });
        return;
      }
      const currentIsrc = readValidIsrc(track.isrc);
      let outcome: CatalogTrackOutcome;
      let takenBy: string | undefined;
      if (!ISRC_PATTERN.test(row.isrc)) {
        // A row without a usable code tells nothing about this track.
        return;
      } else if (currentIsrc === row.isrc) {
        outcome = "same";
      } else if (currentIsrc) {
        outcome = "conflict";
      } else {
        const owner = isrcOwners.get(row.isrc);
        const plannedFor = plannedIsrcs.get(row.isrc);
        if (owner && owner.trackId !== track.id && owner.userId !== release.userId) {
          outcome = "taken";
          takenBy = owner.label;
        } else if (plannedFor && plannedFor.trackId !== track.id && plannedFor.userId !== release.userId) {
          outcome = "taken";
          takenBy = "другой трек этого же файла";
        } else {
          outcome = "fill";
          plannedIsrcs.set(row.isrc, { trackId: track.id, userId: release.userId });
          filledTrackIds.add(track.id);
        }
      }
      tracks.push({
        rowNumber: row.rowNumber,
        upc,
        isrc: row.isrc,
        zvonkoTitle: row.trackTitle,
        releaseId: release.id,
        releaseTitle: release.title,
        artist: release.performer ?? row.artist,
        trackId: track.id,
        trackTitle: [track.title, track.subtitle].filter(Boolean).join(" · "),
        currentIsrc,
        outcome,
        takenBy
      });
    });
  }

  const approved = releases.filter((release) => release.status === "approved" && !release.hidden);
  const toMissing = (release: CatalogDbRelease): CatalogMissingRelease => ({
    releaseId: release.id,
    title: release.title,
    artist: release.performer ?? "—",
    upc: release.upc,
    date: toDateText(release.date)
  });
  const notInZvonko = approved
    .filter((release) => normalizeCatalogUpc(release.upc) && !rowsByUpc.has(normalizeCatalogUpc(release.upc)))
    .map(toMissing)
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const withoutUpc = approved.filter((release) => !normalizeCatalogUpc(release.upc)).map(toMissing);

  const approvedTracks = approved.flatMap((release) => release.tracks);
  const approvedTracksWithIsrcAfter = approvedTracks.filter(
    (track) => readValidIsrc(track.isrc) || filledTrackIds.has(track.id)
  ).length;
  const count = (outcome: CatalogTrackOutcome) => tracks.filter((track) => track.outcome === outcome).length;

  return {
    fileRows: rows.length,
    fileReleases: rowsByUpc.size,
    fileUpcs: [...rowsByUpc.keys()],
    tracks,
    unmatchedTracks,
    notInZvonko,
    withoutUpc,
    notInOurs: notInOurs.sort((a, b) => (b.releaseDate ?? "").localeCompare(a.releaseDate ?? "")),
    totals: {
      fill: count("fill"),
      same: count("same"),
      conflict: count("conflict"),
      taken: count("taken"),
      unmatchedTracks: unmatchedTracks.length,
      notInZvonko: notInZvonko.length,
      withoutUpc: withoutUpc.length,
      notInOurs: notInOurs.length,
      approvedTracks: approvedTracks.length,
      approvedTracksWithIsrcAfter
    }
  };
}

export async function loadCatalogDbReleases(prisma: PrismaClient): Promise<CatalogDbRelease[]> {
  const releases = await prisma.release.findMany({
    where: { status: { in: ["approved", "moderating"] } },
    select: {
      id: true,
      title: true,
      performer: true,
      upc: true,
      status: true,
      userId: true,
      date: true,
      roles: true,
      track: { select: { id: true, title: true, subtitle: true, isrc: true, index: true }, orderBy: { index: "asc" } }
    }
  });
  return releases.map((release) => {
    const roles = release.roles && typeof release.roles === "object" ? (release.roles as Record<string, unknown>) : null;
    return {
      id: release.id,
      title: release.title,
      performer: release.performer,
      upc: release.upc,
      status: String(release.status),
      userId: release.userId,
      date: release.date,
      hidden: getReleaseDeletionState(release.roles)?.status === "deleted" || typeof roles?.mergedIntoReleaseId === "string",
      tracks: release.track
    };
  });
}

export async function previewZvonkoCatalog(params: { prisma: PrismaClient; buffer: ArrayBuffer | Buffer }) {
  const rows = parseZvonkoCatalogFile(params.buffer);
  if (rows.length === 0) throw new Error("В файле нет строк с UPC и ISRC.");
  const releases = await loadCatalogDbReleases(params.prisma);
  return buildZvonkoCatalogReport({ rows, releases });
}

export type CatalogIsrcFill = { trackId: string; isrc: string; replace?: boolean };

/**
 * Writes the ISRC codes the admin confirmed. Each one is checked again against the database:
 * a track that got a code in the meantime keeps it unless `replace` was ticked for a conflict,
 * and a code another artist's track already has is skipped.
 */
export async function applyZvonkoCatalogIsrcs(params: {
  prisma: PrismaClient;
  adminId: string;
  fills: CatalogIsrcFill[];
  sourceFileName?: string;
}): Promise<{ updated: number; skipped: Array<{ trackId: string; isrc: string; reason: string }> }> {
  const fills = params.fills
    .map((fill) => ({ trackId: String(fill.trackId ?? ""), isrc: normalizeIsrc(fill.isrc), replace: fill.replace === true }))
    .filter((fill) => fill.trackId && fill.isrc);
  const skipped: Array<{ trackId: string; isrc: string; reason: string }> = [];
  if (fills.length === 0) return { updated: 0, skipped };

  const tracks = await params.prisma.track.findMany({
    where: { id: { in: fills.map((fill) => fill.trackId) } },
    select: { id: true, isrc: true, releaseId: true, release: { select: { userId: true } } }
  });
  const tracksById = new Map(tracks.map((track) => [track.id, track]));
  const owners = await params.prisma.track.findMany({
    where: { isrc: { in: fills.map((fill) => fill.isrc), mode: "insensitive" } },
    select: { id: true, isrc: true, release: { select: { userId: true } } }
  });

  const updates: Array<{ trackId: string; isrc: string; before: string | null }> = [];
  const planned = new Map<string, string>();
  for (const fill of fills) {
    const track = tracksById.get(fill.trackId);
    if (!track) {
      skipped.push({ ...fill, reason: "трек не найден" });
      continue;
    }
    if (!ISRC_PATTERN.test(fill.isrc)) {
      skipped.push({ ...fill, reason: "неверный ISRC" });
      continue;
    }
    const current = readValidIsrc(track.isrc);
    if (current === fill.isrc) continue;
    if (current && !fill.replace) {
      skipped.push({ ...fill, reason: `у трека уже есть ${current}` });
      continue;
    }
    const foreign = owners.find(
      (owner) => normalizeIsrc(owner.isrc) === fill.isrc && owner.id !== track.id && owner.release.userId !== track.release.userId
    );
    const plannedUser = planned.get(fill.isrc);
    if (foreign || (plannedUser && plannedUser !== track.release.userId)) {
      skipped.push({ ...fill, reason: "код уже стоит у другого трека" });
      continue;
    }
    planned.set(fill.isrc, track.release.userId);
    updates.push({ trackId: track.id, isrc: fill.isrc, before: track.isrc });
  }

  const CHUNK = 100;
  for (let index = 0; index < updates.length; index += CHUNK) {
    const chunk = updates.slice(index, index + CHUNK);
    await params.prisma.$transaction(
      chunk.map((update) => params.prisma.track.update({ where: { id: update.trackId }, data: { isrc: update.isrc } }))
    );
  }

  if (updates.length > 0) {
    await createAdminLog(params.prisma, {
      adminId: params.adminId,
      action: "zvonko_catalog_isrc_fill",
      targetType: "track",
      targetId: null,
      payload: {
        sourceFileName: params.sourceFileName ?? null,
        updated: updates.length,
        changes: updates.map((update) => ({ trackId: update.trackId, before: update.before, after: update.isrc }))
      }
    });
  }

  return { updated: updates.length, skipped };
}

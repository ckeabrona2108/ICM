/**
 * Binds releases that are already on the platforms through Zvonko (sent by hand, before the cabinet)
 * to an artist's account. The release appears in the cabinet as approved, with the title, tracks,
 * UPC and ISRC from Zvonko's catalog export and a cover found on Apple Music / Deezer by UPC.
 * Nothing is delivered again and no payment or tariff slot is taken; audio stays empty until
 * someone uploads the originals as an archive.
 */
import type { PrismaClient } from "@prisma/client";

import { createAdminLog } from "@/lib/admin-log-service";
import { findPlatformAlbumByUpc } from "@/lib/platform-catalog-providers";
import { ISRC_PATTERN, normalizeIsrc } from "@/lib/track-isrc";
import { normalizeCatalogUpc, parseZvonkoCatalogFile, type ZvonkoCatalogRow } from "@/lib/zvonko-catalog";

export const CATALOG_BINDING_MAX_RELEASES = 100;

export interface CatalogBindingMarker {
  source: "zvonko_catalog";
  boundAt: string;
  adminId: string;
  sourceFileName: string | null;
  coverSource: string | null;
}

export interface CatalogBindingResult {
  created: Array<{ releaseId: string; upc: string; title: string; tracks: number; cover: boolean }>;
  skipped: Array<{ upc: string; reason: string }>;
  /** Codes left empty because another artist's track already holds them. */
  isrcSkipped: Array<{ upc: string; track: string; isrc: string }>;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;
}

/** The binding marker on a release, or null for releases made in the cabinet. */
export function readCatalogBinding(roles: unknown): CatalogBindingMarker | null {
  const marker = asRecord(asRecord(roles)?.catalogBinding);
  return marker && marker.source === "zvonko_catalog" ? (marker as unknown as CatalogBindingMarker) : null;
}

export function releaseTypeForTrackCount(count: number): "single" | "ep" | "album" {
  if (count <= 1) return "single";
  if (count <= 6) return "ep";
  return "album";
}

function parseReleaseDate(...values: Array<string | null | undefined>): Date | null {
  for (const value of values) {
    if (!value) continue;
    const iso = /^(\d{4})-(\d{2})-(\d{2})/u.exec(value);
    const ru = /^(\d{2})\.(\d{2})\.(\d{4})/u.exec(value);
    const date = iso
      ? new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])))
      : ru
        ? new Date(Date.UTC(Number(ru[3]), Number(ru[2]) - 1, Number(ru[1])))
        : null;
    if (date && !Number.isNaN(date.getTime())) return date;
  }
  return null;
}

/** Store covers come small in search answers; both CDNs serve the same picture bigger. */
export function enlargeStoreCoverUrl(url: string | null): string | null {
  if (!url) return null;
  return url.replace(/\/\d+x\d+bb\./u, "/1200x1200bb.").replace(/\/\d+x\d+-000000-/u, "/1000x1000-000000-");
}

async function findCoverByUpc(upc: string): Promise<{ url: string; platform: string; releaseDate: string | null } | null> {
  for (const platform of ["apple_music", "deezer"]) {
    const album = await findPlatformAlbumByUpc(platform, upc).catch(() => null);
    const url = enlargeStoreCoverUrl(album?.coverUrl ?? null);
    if (url) return { url, platform, releaseDate: album?.releaseDate ?? null };
  }
  return null;
}

export async function bindZvonkoCatalogReleases(params: {
  prisma: PrismaClient;
  adminId: string;
  userId: string;
  buffer: ArrayBuffer | Buffer;
  upcs: string[];
  sourceFileName?: string;
  findCover?: typeof findCoverByUpc;
  now?: Date;
}): Promise<CatalogBindingResult> {
  const { prisma } = params;
  const now = params.now ?? new Date();
  const findCover = params.findCover ?? findCoverByUpc;
  const result: CatalogBindingResult = { created: [], skipped: [], isrcSkipped: [] };

  const wanted = [...new Set(params.upcs.map(normalizeCatalogUpc).filter(Boolean))];
  if (wanted.length === 0) throw new Error("Не выбрано ни одного релиза.");
  if (wanted.length > CATALOG_BINDING_MAX_RELEASES) {
    throw new Error(`За раз можно привязать не больше ${CATALOG_BINDING_MAX_RELEASES} релизов.`);
  }

  const owner = await prisma.user.findUnique({ where: { id: params.userId }, select: { id: true } });
  if (!owner) throw new Error("Пользователь не найден.");

  // Rows are read from the file again on the server, so nothing in the request decides titles or codes.
  const rowsByUpc = new Map<string, ZvonkoCatalogRow[]>();
  for (const row of parseZvonkoCatalogFile(params.buffer)) {
    if (!row.upc) continue;
    const list = rowsByUpc.get(row.upc) ?? [];
    list.push(row);
    rowsByUpc.set(row.upc, list);
  }

  const existing = await prisma.release.findMany({ where: { upc: { not: null } }, select: { upc: true } });
  const takenUpcs = new Set(existing.map((release) => normalizeCatalogUpc(release.upc)).filter(Boolean));

  const allIsrcs = wanted.flatMap((upc) => (rowsByUpc.get(upc) ?? []).map((row) => row.isrc)).filter((isrc) => ISRC_PATTERN.test(isrc));
  const isrcOwners = allIsrcs.length
    ? await prisma.track.findMany({
        where: { isrc: { in: allIsrcs, mode: "insensitive" } },
        select: { isrc: true, release: { select: { userId: true } } }
      })
    : [];
  const foreignIsrcs = new Set(
    isrcOwners.filter((track) => track.release.userId !== params.userId).map((track) => normalizeIsrc(track.isrc))
  );

  for (const upc of wanted) {
    const rows = rowsByUpc.get(upc);
    if (!rows || rows.length === 0) {
      result.skipped.push({ upc, reason: "нет в файле" });
      continue;
    }
    if (takenUpcs.has(upc)) {
      result.skipped.push({ upc, reason: "релиз с этим UPC уже есть в кабинете" });
      continue;
    }

    const first = rows[0];
    const title = (first.albumTitle || first.trackTitle || "").trim();
    if (!title) {
      result.skipped.push({ upc, reason: "в файле нет названия" });
      continue;
    }
    const cover = await findCover(upc);
    const date = parseReleaseDate(first.releaseDate, cover?.releaseDate) ?? now;
    const marker: CatalogBindingMarker = {
      source: "zvonko_catalog",
      boundAt: now.toISOString(),
      adminId: params.adminId,
      sourceFileName: params.sourceFileName ?? null,
      coverSource: cover?.platform ?? null
    };

    const tracks = rows.map((row, index) => {
      const isrc = ISRC_PATTERN.test(row.isrc) && !foreignIsrcs.has(row.isrc) ? row.isrc : null;
      if (ISRC_PATTERN.test(row.isrc) && !isrc) {
        result.isrcSkipped.push({ upc, track: row.trackTitle, isrc: row.isrc });
      }
      return {
        title: row.trackTitle.trim() || title,
        isrc,
        index: index + 1
      };
    });

    const release = await prisma.$transaction(async (tx) => {
      const created = await tx.release.create({
        data: {
          preview: cover?.url ?? "",
          title,
          date,
          upc,
          userId: params.userId,
          language: "rus",
          performer: first.artist.trim() || null,
          genre: "Не указан",
          startDate: date,
          preorderDate: date,
          type: releaseTypeForTrackCount(rows.length),
          // Paid long ago outside the cabinet: never shown as unpaid, never counted against the tariff.
          confirmed: true,
          status: "approved",
          roles: {
            lifecycleState: "approved",
            submittedToModeration: false,
            timeline: { approvedAt: now.toISOString() },
            catalogBinding: { ...marker }
          }
        },
        select: { id: true }
      });
      await tx.track.createMany({
        data: tracks.map((track) => ({
          releaseId: created.id,
          title: track.title,
          isrc: track.isrc,
          preview_start: "00:00",
          language: "rus",
          track: "",
          author_rights: "100",
          index: track.index
        }))
      });
      return created;
    });

    takenUpcs.add(upc);
    result.created.push({ releaseId: release.id, upc, title, tracks: tracks.length, cover: Boolean(cover) });
  }

  if (result.created.length > 0) {
    await createAdminLog(prisma, {
      adminId: params.adminId,
      action: "zvonko_catalog_bind_releases",
      targetType: "user",
      targetId: params.userId,
      payload: {
        sourceFileName: params.sourceFileName ?? null,
        created: result.created.map((item) => ({ releaseId: item.releaseId, upc: item.upc })),
        skipped: result.skipped,
        isrcSkipped: result.isrcSkipped
      }
    });
  }

  return result;
}

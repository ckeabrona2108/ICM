import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import * as XLSX from "xlsx";

import {
  bindZvonkoCatalogReleases,
  enlargeStoreCoverUrl,
  readCatalogBinding,
  releaseTypeForTrackCount
} from "@/lib/zvonko-catalog-binding";

function catalogFile(rows: Array<Array<string | number>>): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet([["upc", "isrc", "track_name", "album_name", "artist_name", "release_date"], ...rows]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "catalog");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

function fakePrisma(options: { existingUpcs?: string[]; isrcOwners?: Array<{ isrc: string; userId: string }> } = {}) {
  const releases: Array<Record<string, unknown>> = [];
  const tracks: Array<Record<string, unknown>> = [];
  const logs: unknown[] = [];
  const client = {
    user: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === "artist-1" ? { id: "artist-1" } : null) },
    release: {
      findMany: async () => (options.existingUpcs ?? []).map((upc) => ({ upc })),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = `rel-${releases.length + 1}`;
        releases.push({ id, ...data });
        return { id };
      }
    },
    track: {
      findMany: async () => (options.isrcOwners ?? []).map((owner) => ({ isrc: owner.isrc, release: { userId: owner.userId } })),
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        tracks.push(...data);
        return { count: data.length };
      }
    },
    adminLog: { create: async (args: unknown) => (logs.push(args), {}) },
    admin_logs: { create: async (args: unknown) => (logs.push(args), {}) },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(client)
  };
  return { prisma: client as unknown as PrismaClient, releases, tracks, logs };
}

const noCover = async () => null;

test("bound release is approved, paid, marked and keeps Zvonko's codes", async () => {
  const { prisma, releases, tracks } = fakePrisma();
  const buffer = catalogFile([
    ["0123456789012", "RUAGT2400001", "Первый", "Альбом", "Славик", "2024-03-01"],
    ["0123456789012", "RUAGT2400002", "Второй", "Альбом", "Славик", "2024-03-01"],
    ["5555555555555", "RUAGT2400003", "Сингл", "Сингл", "Славик", "2024-05-01"]
  ]);
  const result = await bindZvonkoCatalogReleases({
    prisma,
    adminId: "admin-1",
    userId: "artist-1",
    buffer,
    upcs: ["0123456789012"],
    findCover: async () => ({ url: "https://cover.example/1200x1200bb.jpg", platform: "apple_music", releaseDate: null }),
    now: new Date("2026-12-08T10:00:00Z")
  });

  assert.equal(result.created.length, 1);
  assert.equal(releases.length, 1);
  const release = releases[0];
  assert.equal(release.status, "approved");
  assert.equal(release.confirmed, true);
  assert.equal(release.upc, "123456789012");
  assert.equal(release.title, "Альбом");
  assert.equal(release.type, "ep");
  assert.equal(release.preview, "https://cover.example/1200x1200bb.jpg");
  assert.equal((release.date as Date).toISOString().slice(0, 10), "2024-03-01");
  assert.equal(readCatalogBinding(release.roles)?.adminId, "admin-1");
  assert.deepEqual(
    tracks.map((track) => [track.title, track.isrc, track.index, track.track]),
    [
      ["Первый", "RUAGT2400001", 1, ""],
      ["Второй", "RUAGT2400002", 2, ""]
    ]
  );
});

test("a UPC already in the cabinet is skipped and a foreign ISRC is left empty", async () => {
  const { prisma, releases, tracks } = fakePrisma({
    existingUpcs: ["0123456789012"],
    isrcOwners: [{ isrc: "RUAGT2400003", userId: "someone-else" }]
  });
  const buffer = catalogFile([
    ["123456789012", "RUAGT2400001", "Первый", "Альбом", "Славик", "2024-03-01"],
    ["5555555555555", "RUAGT2400003", "Сингл", "Сингл", "Славик", "2024-05-01"]
  ]);
  const result = await bindZvonkoCatalogReleases({
    prisma,
    adminId: "admin-1",
    userId: "artist-1",
    buffer,
    upcs: ["123456789012", "5555555555555", "999"],
    findCover: noCover
  });

  assert.deepEqual(result.skipped.map((item) => item.upc).sort(), ["123456789012", "999"]);
  assert.equal(releases.length, 1);
  assert.equal(releases[0].preview, "");
  assert.equal(tracks[0].isrc, null);
  assert.deepEqual(result.isrcSkipped, [{ upc: "5555555555555", track: "Сингл", isrc: "RUAGT2400003" }]);
});

test("unknown artist and empty selection are refused", async () => {
  const { prisma } = fakePrisma();
  const buffer = catalogFile([["5555555555555", "RUAGT2400003", "Сингл", "Сингл", "Славик", "2024-05-01"]]);
  await assert.rejects(
    bindZvonkoCatalogReleases({ prisma, adminId: "a", userId: "nobody", buffer, upcs: ["5555555555555"], findCover: noCover }),
    /не найден/u
  );
  await assert.rejects(
    bindZvonkoCatalogReleases({ prisma, adminId: "a", userId: "artist-1", buffer, upcs: [], findCover: noCover }),
    /Не выбрано/u
  );
});

test("store covers are asked for in a large size; type follows the track count", () => {
  assert.equal(
    enlargeStoreCoverUrl("https://is1-ssl.mzstatic.com/image/thumb/Music/x/300x300bb.jpg"),
    "https://is1-ssl.mzstatic.com/image/thumb/Music/x/1200x1200bb.jpg"
  );
  assert.equal(
    enlargeStoreCoverUrl("https://e-cdns-images.dzcdn.net/images/cover/abc/250x250-000000-80-0-0.jpg"),
    "https://e-cdns-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg"
  );
  assert.equal(releaseTypeForTrackCount(1), "single");
  assert.equal(releaseTypeForTrackCount(4), "ep");
  assert.equal(releaseTypeForTrackCount(12), "album");
});

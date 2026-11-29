import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";

import { isValidIsrc, normalizeIsrc, parseIsrcPaste, readValidIsrc } from "@/lib/track-isrc";
import {
  buildZvonkoCatalogReport,
  catalogTitleKey,
  pairCatalogRowsWithTracks,
  parseZvonkoCatalogFile,
  type CatalogDbRelease,
  type ZvonkoCatalogRow
} from "@/lib/zvonko-catalog";

test("ISRC is normalized and junk values count as empty", () => {
  assert.equal(normalizeIsrc(" ru-agt-23-32748 "), "RUAGT2332748");
  assert.equal(isValidIsrc("RU-AGT-23-32748"), true);
  assert.equal(isValidIsrc("RUAGT233274"), false);
  assert.equal(readValidIsrc("."), null);
  assert.equal(readValidIsrc("1"), null);
  assert.equal(readValidIsrc("qtagd2639828"), "QTAGD2639828");
});

test("a pasted column of ISRC codes keeps its order", () => {
  assert.deepEqual(parseIsrcPaste("RUAGT2407467\nRUAGT2407468\r\n RU-AGT-24-07469\tjunk"), [
    "RUAGT2407467",
    "RUAGT2407468",
    "RUAGT2407469"
  ]);
  assert.deepEqual(parseIsrcPaste("no codes here"), []);
});

test("titles match across case, punctuation and a decomposed «й»", () => {
  assert.equal(catalogTitleKey("Поцелуй в мозг"), catalogTitleKey("Поцелуй в мозг"));
  assert.equal(catalogTitleKey("Кто сказал?"), catalogTitleKey("кто сказал"));
});

const row = (upc: string, isrc: string, trackTitle: string, rowNumber = 2): ZvonkoCatalogRow => ({
  rowNumber,
  upc,
  isrc,
  trackTitle,
  albumTitle: trackTitle,
  artist: "Artist",
  releaseDate: "2026-11-01"
});

test("catalog rows pair with tracks by title, subtitle and the single-track case", () => {
  const tracks = [
    { id: "a", title: "Целовать", subtitle: null, isrc: null, index: 1 },
    { id: "b", title: "Целовать", subtitle: "Speed Up", isrc: null, index: 2 }
  ];
  const paired = pairCatalogRowsWithTracks(
    [row("1", "RUAAA2500001", "Целовать (Speed Up)"), row("1", "RUAAA2500002", "Целовать")],
    tracks
  );
  assert.deepEqual(paired.map((track) => track?.id), ["b", "a"]);

  const single = pairCatalogRowsWithTracks([row("2", "RUAAA2500003", "Другое название")], [
    { id: "c", title: "1", subtitle: null, isrc: "", index: 0 }
  ]);
  assert.equal(single[0]?.id, "c");

  const contained = pairCatalogRowsWithTracks(
    [row("3", "RUAAA2500004", "already"), row("3", "RUAAA2500005", "Get out")],
    [
      { id: "d", title: "TURT- already", subtitle: null, isrc: null, index: 1 },
      { id: "e", title: "TURT - Get out", subtitle: null, isrc: null, index: 2 }
    ]
  );
  assert.deepEqual(contained.map((track) => track?.id), ["d", "e"]);
});

test("the report fills empty codes, keeps conflicts and lists releases missing on either side", () => {
  const releases: CatalogDbRelease[] = [
    {
      id: "r1", title: "Album", performer: "A", upc: "5063466403483", status: "approved", userId: "u1", date: "2026-10-01", hidden: false,
      tracks: [
        { id: "t1", title: "One", subtitle: null, isrc: null, index: 1 },
        { id: "t2", title: "Two", subtitle: null, isrc: "US7VG2451275", index: 2 }
      ]
    },
    { id: "r2", title: "Lost", performer: "B", upc: "5063635054690", status: "approved", userId: "u2", date: "2026-11-01", hidden: false, tracks: [] },
    { id: "r3", title: "No code", performer: "C", upc: null, status: "approved", userId: "u3", date: null, hidden: false, tracks: [] },
    { id: "r4", title: "Merged copy", performer: "A", upc: "5000000000001", status: "approved", userId: "u1", date: null, hidden: true, tracks: [] },
    // The same recording on the artist's single: sharing the ISRC is fine.
    {
      id: "r5", title: "One", performer: "A", upc: "5063466403490", status: "approved", userId: "u1", date: null, hidden: false,
      tracks: [{ id: "t5", title: "One", subtitle: null, isrc: null, index: 1 }]
    }
  ];
  const report = buildZvonkoCatalogReport({
    rows: [
      row("5063466403483", "RUAGT2407467", "One"),
      row("5063466403483", "RUA1D2507403", "Two"),
      row("5063466403483", "RUAGT2407469", "Three"),
      row("5063466403490", "RUAGT2407467", "One"),
      row("5099999999999", "RUAGT2407470", "Foreign")
    ],
    releases
  });
  assert.equal(report.totals.fill, 2);
  assert.equal(report.totals.conflict, 1);
  assert.equal(report.totals.unmatchedTracks, 1);
  assert.deepEqual(report.notInZvonko.map((item) => item.releaseId), ["r2"]);
  assert.deepEqual(report.withoutUpc.map((item) => item.releaseId), ["r3"]);
  assert.deepEqual(report.notInOurs.map((item) => item.upc), ["5099999999999"]);
});

test("another artist's track keeps its ISRC: the code is reported as taken", () => {
  const report = buildZvonkoCatalogReport({
    rows: [row("111", "RUAGT2407467", "Song")],
    releases: [
      { id: "r1", title: "Song", performer: "A", upc: "111", status: "approved", userId: "u1", date: null, hidden: false, tracks: [{ id: "t1", title: "Song", subtitle: null, isrc: null, index: 1 }] },
      { id: "r2", title: "Other", performer: "B", upc: "222", status: "approved", userId: "u2", date: null, hidden: false, tracks: [{ id: "t2", title: "Other", subtitle: null, isrc: "RUAGT2407467", index: 1 }] }
    ]
  });
  assert.equal(report.tracks[0]?.outcome, "taken");
});

test("the Zvonko catalog export is read from xlsx, duplicates per contract dropped", () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ["track_id", "upc", "isrc", "track_name", "album_name", "artist_name", "release_date"],
    [1, "3617227687135", "DGA092363145", "Drop", "DROP SEASON", "АРЧИС", 45310],
    [1, "3617227687135", "DGA092363145", "Drop", "DROP SEASON", "АРЧИС", 45310],
    [2, "3617227687135", "DGA092363146", "Малая", "DROP SEASON", "АРЧИС", 45310]
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Sheet");
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const rows = parseZvonkoCatalogFile(buffer);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].releaseDate, "2024-01-19");
  assert.equal(rows[1].isrc, "DGA092363146");
});

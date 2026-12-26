import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";

import { compareAgeBands, normalizeAudienceValue } from "@/lib/analytics-audience";
import {
  buildExtendedAnalyticsRows,
  describeAnalyticsCsvScope,
  parseAnalyticsCsv,
  readAnalyticsCsvColumns
} from "@/lib/analytics-import-service";
import { spreadsheetToAnalyticsCsv } from "@/lib/analytics-spreadsheet";

// Headers as Zvonko's analytics table names its columns.
const ZVONKO_CSV = [
  "Название,Артист,Альбом,Страна,ISRC,Дата,UPC,Площадка,Тип устройства,Операционная система,Возраст,Пол,Все прослушивания,Прослушивания больше 30 секунд",
  "One,A,Album,RU,RUAGT2407467,2026-11-20,5063466403483,Яндекс Музыка,Мобильное устройство,iOS,18-24,Мужской,100,40",
  "One,A,Album,RU,RUAGT2407467,2026-11-20,5063466403483,Яндекс Музыка,Настольный ПК,Windows,25-34,Женский,50,20",
  "Two,A,Album,BY,RUAGT2407468,2026-11-20,5063466403483,VK Музыка,Мобильное устройство,Android,Неизвестно,,30,10"
].join("\n");

test("Zvonko's analytics columns are recognised", () => {
  const columns = readAnalyticsCsvColumns(ZVONKO_CSV);
  for (const key of ["track", "upc", "isrc", "report_date", "country", "platform", "device", "os", "age", "gender", "streams", "pay_streams"]) {
    assert.ok(columns.has(key), key);
  }
  const scope = describeAnalyticsCsvScope(columns);
  assert.equal(scope.base, true);
  assert.equal(scope.tracks, true);
  assert.deepEqual(scope.audience, ["age", "gender", "device", "os"]);

  const rows = parseAnalyticsCsv(ZVONKO_CSV, new Date("2026-11-01T00:00:00.000Z"));
  assert.equal(rows.length, 3);
  assert.equal(rows[0].pay_streams, 40);
  assert.equal(rows[0].gender, "male");
  assert.equal(rows[1].device, "desktop");
  assert.equal(rows[2].age, "unknown");
});

test("an export with only audience columns keeps the main numbers", () => {
  const scope = describeAnalyticsCsvScope(new Set(["upc", "report_date", "age", "gender", "streams"]));
  assert.equal(scope.base, false);
  assert.deepEqual(scope.audience, ["age", "gender"]);
  assert.equal(describeAnalyticsCsvScope(new Set(["upc", "country", "streams"])).base, true);
});

test("track and audience rows add up per release, ISRC and group", () => {
  const rows = parseAnalyticsCsv(ZVONKO_CSV, new Date("2026-11-01T00:00:00.000Z"));
  const result = buildExtendedAnalyticsRows({
    rows,
    releaseFor: (upc) => (upc === "5063466403483" ? { id: "r1", userId: "u1" } : undefined),
    tracksByRelease: new Map([["r1", [{ id: "t1", title: "One", isrc: "RUAGT2407467" }, { id: "t2", title: "Two", isrc: null }]]]),
    periodDays: 30,
    scope: { tracks: true, audience: ["age", "gender", "device", "os"] }
  });
  const one = result.tracks.find((item) => item.isrc === "RUAGT2407467");
  assert.equal(one?.streams, 150);
  assert.equal(one?.track_id, "t1");
  // Track "Two" has no ISRC in our base yet: found by title.
  assert.equal(result.tracks.find((item) => item.isrc === "RUAGT2407468")?.track_id, "t2");
  const mobile = result.audience.find((item) => item.dimension === "device" && item.value === "mobile");
  assert.equal(mobile?.streams, 130);
  const total = result.audience.filter((item) => item.dimension === "gender").reduce((sum, item) => sum + item.streams, 0);
  assert.equal(total, 180);
});

test("audience values are normalised and age bands sorted", () => {
  assert.equal(normalizeAudienceValue("os", "MacOS"), "macOS");
  assert.equal(normalizeAudienceValue("os", "Веб-браузер"), "web");
  assert.equal(normalizeAudienceValue("device", "Остальные"), "other");
  assert.equal(normalizeAudienceValue("device", "Остальное"), "other");
  assert.equal(normalizeAudienceValue("os", "Остальное"), "other");
  assert.equal(normalizeAudienceValue("gender", "Женщины"), "female");
  assert.equal(normalizeAudienceValue("age", "18 – 24"), "18-24");
  assert.deepEqual(["unknown", "25-34", "<18", "65+", "18-24"].sort(compareAgeBands), ["<18", "18-24", "25-34", "65+", "unknown"]);
});

test("an xlsx export becomes CSV with ISO dates", () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ["Дата", "UPC", "Все прослушивания"],
    [46346, "5064133936495", 12],
    [new Date(Date.UTC(2026, 10, 21)), "5064133936495", 3]
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Sheet");
  const csv = spreadsheetToAnalyticsCsv(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer);
  const lines = csv.split("\n");
  assert.equal(lines[0], "Дата,UPC,Все прослушивания");
  assert.equal(lines[1], "2026-11-20,5064133936495,12");
  assert.match(lines[2], /^2026-11-2[01],5064133936495,3$/u);
});

test("whole rows of the report keep every column together and add up to the report", () => {
  const release = { id: "r1", userId: "u1" };
  const build = (detail: boolean) =>
    buildExtendedAnalyticsRows({
      rows: parseAnalyticsCsv(ZVONKO_CSV, new Date("2026-11-20T00:00:00Z")),
      releaseFor: () => release,
      tracksByRelease: new Map(),
      periodDays: 30,
      scope: { tracks: true, audience: ["age", "gender", "device", "os"], detail }
    }).detail;
  const rows = build(true);
  assert.equal(rows.length, 3);
  assert.equal(rows.reduce((sum, row) => sum + row.streams, 0), 180);
  const { device, os, age, gender, isrc, upc } = rows[0];
  assert.deepEqual({ device, os, age, gender, isrc, upc }, { device: "mobile", os: "iOS", age: "18-24", gender: "male", isrc: "RUAGT2407467", upc: "5063466403483" });
  assert.equal(rows[2].age, "unknown");
  assert.deepEqual(build(false), []);
});

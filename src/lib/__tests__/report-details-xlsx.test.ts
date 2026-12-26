// @ts-nocheck
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as XLSX from "xlsx";

import { distributeAmount, reportDateIso } from "@/lib/report-line-amounts";
import { reportDetailsWorkbook } from "@/lib/report-details-xlsx";
import { breakdownByTracks } from "@/lib/report-track-breakdown";
import { detectDecimalSign, readAmountText } from "@/lib/royalty-report-file";
import { buildGroupedFinancialPreviewInputs, detectSmartColumns, parseInputFile } from "@/lib/smart-catalog-sync-service";

const HEADER = ["Код", "Название", "Исполнитель", "Лейбл", "Платформа ", "Вид использования", "Количество", "Начало реализации", "Окончание реализации", "Собранная сумма", "Вознаграждение Лицензиара (Авторские)", "Вознаграждение Лицензиара (Смежные)", "Вознаграждение Лицензиара (Всего)"];
const book = (sheets, bookType = "xlsx") => {
  const workbook = XLSX.utils.book_new();
  sheets.forEach((rows, index) => XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), `Страница ${index + 1}`));
  return XLSX.write(workbook, { type: "buffer", bookType });
};
const read = async (name, buffer) => {
  const parsed = await parseInputFile(name, buffer);
  const columns = detectSmartColumns(parsed.headers);
  return { parsed, columns, groups: buildGroupedFinancialPreviewInputs(parsed.rows, columns) };
};

test("0.112 is kopecks, not a hundred and twelve roubles, and small lines are not lost", async () => {
  const lines = Array.from({ length: 10 }, () => ["GUT1", "А", "Б", "Л", "Spotify", "Subscription", 1, 45839, 45930, 0.005, 0.004, 0, 0.004]);
  const { groups } = await read("r.xlsx", book([[HEADER, ["GUT1", "А", "Б", "Л", "vk", "Subscription", 18, 45839, 45930, 0.14, 0.112, 0, 0.112], ["GUT1", "А", "Б", "Л", "vk", "Subscription", 1, 45839, 45930, 2, 1.234, 0, 1.234], ...lines]]));
  assert.equal(groups[0].normalized.royalty_total, "1.39");
  assert.equal(groups[0].raw.SourceRowsData[0].amount, 0.112);
  assert.equal(groups[0].raw.SourceRowsData[1].amount, 1.234);
  assert.equal(groups[0].raw.SourceRowsData[0].periodStart, "2025-07-01");
});

test("the details are found on the second sheet, in xlsx and in ods saved with a double extension", async () => {
  const sheets = [
    [["Отчетная ведомость (Акт)"], ["Отчётный период", "с 01.04.2025 по 30.06.2025"], ["", "", "Кол-во", "Сумма"], ["Доход от использования объектов", "", 92605, 2882.22]],
    [["Детализация к отчетной ведомости"], HEADER, ["GUT1", "А", "Б", "Л", "vk", "Subscription", 3, "01.04.2025", "30.06.2025", 1, 0, 0.8, 0.8]]
  ];
  for (const [name, type] of [["q.xlsx", "xlsx"], ["q.xlsx.ods", "ods"]]) {
    const { groups } = await read(name, book(sheets, type));
    assert.equal(groups.length, 1, name);
    assert.equal(groups[0].normalized.royalty_total, "0.80");
    assert.equal(groups[0].normalized.release_date, "2025-04-01");
  }
});

test("UPC written into the code column and an English header are understood", async () => {
  const header = ["Code", "Track Name", "Artist Name", "Label Name", "Service", "Usage Type", "Units", "Start Date", "End Date", "Gross Revenue", "Licensor Remuneration (Copyright)", "Licensor Remuneration (Related Rights)", "Licensor Remuneration (Total)"];
  const { columns, groups } = await read("en.csv", Buffer.from([header.join(";"), "5063466998422;Song;Artist;Label;Spotify;Stream;1.234;01.04.2025;30.06.2025;10,00;2,00;6,00;8,00"].join("\n")));
  assert.equal(groups[0].normalized.upc, "5063466998422");
  assert.equal(groups[0].normalized.royalty_total, "8.00");
  assert.equal(groups[0].normalized.quantity, "1234");
  assert.deepEqual([columns.title, columns.artist, columns.label, columns.platform, columns.release_date, columns.end_date], ["Track Name", "Artist Name", "Label Name", "Service", "Start Date", "End Date"]);
  assert.deepEqual([columns.royalty_author, columns.royalty_related, columns.royalty_total], header.slice(10));
});

test("decimal sign and dates", () => {
  assert.equal(detectDecimalSign(["1.234", "0,12"]), ",");
  assert.equal(detectDecimalSign(["1,234.50"]), ".");
  assert.equal(detectDecimalSign(["1.234"]), null);
  assert.equal(readAmountText("1 234,5", ","), "1234.5");
  assert.equal(readAmountText("−0,30", ","), "-0.3");
  assert.equal(reportDateIso("01.04.2025"), "2025-04-01");
  assert.equal(reportDateIso("04.2025"), null);
});

test("lines always add up to the total", () => {
  for (const [total, weights] of [[900, [333.33, 333.33, 333.34]], [0.05, Array(40).fill(0.0014)], [1.23, [5, -1, 0, 2]]]) {
    const lines = distributeAmount(total, weights);
    assert.equal(Math.round(lines.reduce((sum, line) => sum + line * 100, 0)), Math.round(total * 100));
  }
});

test("artist's file: 1000 collected, 900 credited, every sum in it is 900 and nothing hints at the rest", () => {
  const item = (id, platformName, gross) => ({ id, platformName, upc: "5063466998422", releaseTitle: "Песня", artistName: "Артист", labelName: "Лейбл", usageType: "Subscription", quantity: 10, periodStart: "45748", periodEnd: "30.06.2025", amount: gross, authorAmount: gross * 0.2, relatedAmount: gross * 0.8 });
  const report = { quarterLabel: "2 квартал 2025", amount: 900, periodStart: "2025-04-01T00:00:00.000Z", periodEnd: "2025-06-30T23:59:59.999Z", items: [item("1", "vk", 600), item("2", "Spotify", 400)] };
  const file = reportDetailsWorkbook([report]);
  const workbook = XLSX.read(file.content, { type: "buffer" });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets["Детализация"], { header: 1, defval: "" });
  const header = rows[2];
  const column = (label) => rows.slice(3).map((row) => row[header.indexOf(label)]);
  assert.deepEqual(column("Ваше вознаграждение"), [540, 360]);
  assert.deepEqual(column("Авторские права"), [108, 72]);
  assert.deepEqual(column("Смежные права"), [432, 288]);
  assert.equal(rows[1][header.indexOf("Ваше вознаграждение")], 900);
  assert.equal(column("UPC")[0], "5063466998422");
  assert.doesNotMatch(JSON.stringify(Object.values(workbook.Sheets).map((sheet) => XLSX.utils.sheet_to_json(sheet, { header: 1 }))), /1000|600|комисс|собранн/iu);
  assert.equal(reportDetailsWorkbook([{ ...report, items: [] }]), null);
});

test("an album: every track of the release has its own platforms, months and sums", () => {
  const line = (releaseTitle, albumTitle, platformName, periodStart, periodEnd, amount) => ({ upc: "111", releaseTitle, albumTitle, artistName: "Артист", platformName, usageType: "Subscription", quantity: 5, periodStart, periodEnd, amount, authorAmount: amount, relatedAmount: 0 });
  const items = [
    line("Северный лес", "Северный ветер", "vk", "2025-10-01", "2025-10-31", 1),
    line("Северный лес", "Северный ветер", "vk", "2025-11-01", "2025-11-30", 2),
    line("Северный лес", "Северный ветер", "vk", "2025-10-01", "2025-10-31", 0.5),
    // Named like the album, so the import keeps no release name on it.
    line("Северный ветер", null, "Spotify", "2025-07-01", "2025-09-30", 4),
    { ...line("Сингл", null, "vk", "2025-10-01", "2025-10-15", 1), upc: "222" }
  ];
  const releases = breakdownByTracks(items);
  assert.deepEqual(releases.map((release) => [release.title, release.tracks.length, release.amount]), [["Северный ветер", 2, 7.5], ["Сингл", 1, 1]]);
  assert.deepEqual(releases[0].tracks[1].lines.map((row) => [row.platform, row.period, row.usage, row.count, row.amount]), [["vk", "Октябрь 2025", "Подписка", 10, 1.5], ["vk", "Ноябрь 2025", "Подписка", 5, 2]]);
  assert.equal(releases[0].tracks[0].lines[0].period, "3 квартал 2025");
  assert.equal(releases[1].tracks[0].lines[0].period, "01.10.2025 – 15.10.2025");

  const png = readFileSync("public/brand/document-logo.png");
  const file = reportDetailsWorkbook([{ quarterLabel: "4 квартал 2025", amount: 8.5, periodStart: "2025-10-01", periodEnd: "2025-12-31", items }], png);
  const rows = XLSX.utils.sheet_to_json(XLSX.read(file.content, { type: "buffer" }).Sheets["По трекам"], { header: 1, defval: "" });
  assert.equal(rows[1].at(-1), 8.5);
  assert.deepEqual(rows.slice(3).map((row) => row[0]), ["Артист — Северный ветер", "1. Северный ветер", "Spotify", "2. Северный лес", "vk", "vk", "Артист — Сингл", "1. Сингл", "vk"]);
  assert.ok(file.content.includes("xl/media/logo.png"));
});

import assert from "node:assert/strict";
import test from "node:test";

import * as XLSX from "xlsx";

import { buildArtistTemplate, buildTransferSheet, buildTransferSheetRows, readSheetRows, sheetPrompt } from "@/lib/catalog-transfer-sheet";
import {
  cleanLanguage,
  cleanReleaseDate,
  findTransferLookalikes,
  isTransferArrived,
  listTransferringReleases,
  pastedTextToRows,
  releasesCount,
  rowsToTransferReleases,
  TRANSFER_HINTS,
  TRANSFER_CODE_COLUMN,
  TRANSFER_SHEET_COLUMNS,
  transferContractReleases,
  transferHint,
  transferStep,
  upcForms,
  upcLooksValid,
  validateTransferDraft,
  type CatalogTransferRequest
} from "@/lib/catalog-transfer-shared";

// Same layout as «Перенос 2.xlsx» (made-up names and codes). 45933 is Excel's 2025-10-03.
const RU = "Русский (Russian)";
const CLIP = "00:00:00 / 00:00:00";
const SHEET: unknown[][] = [
  ["Дистрибьютор / Площадки:"],
  ["", "", "Zvonko: Локальные витрины"],
  ["", "", "Gosilk: Нет"],
  ["", "", "Testy", "Артист 2"],
  ["ВК", "", "https://vk.com/artist/testy"],
  ["Apple Music"],
  ["Spotify"],
  ["I. Релиз", "", "", "", "", "", "", "", "", "II. Трек-лист"],
  [...TRANSFER_SHEET_COLUMNS],
  [1, "Ночь", "Testy", "EP", "Hip-Hop", "", "Test Records", 45933, "Все страны", 1, CLIP, "Да", RU, "RUA1H2565940", "5063827183566", "GUT1", "HOPE", "Иванов Иван", "Петров Пётр", "Testy", "Петров Пётр", 100, 100, 2025, 100, 100, "Да", 45933],
  [1, "Ночь", "Testy", "EP", "Hip-Hop", "", "Test Records", 45933, "Все страны", 2, CLIP, "Нет", RU, "RUA1H2565941", 5063827183566, "", "WEIRD", "Иванов Иван", "Без слов", "Testy, Гость", "Сидоров Олег", 100, 100, 2025, 100, 100, "Нет", 45933],
  [2, "loseaway", "Testy", "Single", "Soul", "", "ICECREAMMUSIC", 45856, "Все страны", 1, CLIP, "Нет", RU, "RUA1H2509237", "5063673430036", "", "loseaway", "Петров Пётр, Иванов Иван", "Петров Пётр", "Testy", "Петров Пётр", 50, 80, 2024, 90, 80, "Да", 45850]
];

const request = (over: Partial<CatalogTransferRequest>) =>
  ({ id: "x", userId: "u", previousDistributor: "Believe", releases: [], status: "sent", comment: null, history: [], createdAt: "", updatedAt: "", ...over }) as CatalogTransferRequest;

test("sheet rows group into releases, release and track columns kept apart", () => {
  const { releases, skipped, warnings, artistLinks } = rowsToTransferReleases(SHEET);
  assert.equal(skipped, 0);
  assert.deepEqual(warnings, []);
  assert.deepEqual(releases.map((r) => [r.upc, r.title, r.type, r.imprint, r.releaseDate, r.tracks.length]), [
    ["5063827183566", "Ночь", "EP", "Test Records", "2025-10-03", 2],
    ["5063673430036", "loseaway", "Single", "ICECREAMMUSIC", "2025-07-18", 1]
  ]);
  const [first, second] = releases[0].tracks;
  assert.deepEqual([first.title, first.explicit, first.hasLyrics, first.language], ["HOPE", true, true, RU]);
  assert.deepEqual([second.artist, second.producer, second.explicit], ["Testy, Гость", "Сидоров Олег", false]);
  assert.equal(releases[1].tracks[0].copyrightShare, 50);
  assert.deepEqual(artistLinks, [{ artist: "Testy", vk: "https://vk.com/artist/testy", apple: "", spotify: "" }]);
});

test("a release whose rows disagree is reported, not silently merged", () => {
  const rows = structuredClone(SHEET);
  rows[10][3] = "Album";
  const { releases, warnings } = rowsToTransferReleases(rows);
  assert.equal(releases[0].type, "EP");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Ночь.*типы.*EP/u);
});

test("pasted rows without a header read in the sheet's column order, wherever they start", () => {
  for (const from of [0, 1, 9]) {
    const text = SHEET.slice(9).map((row) => row.slice(from).join("\t")).join("\n");
    const { releases } = rowsToTransferReleases(pastedTextToRows(text));
    assert.deepEqual(releases.map((r) => [r.upc, r.tracks.length, r.tracks[0].title]), [["5063827183566", 2, "HOPE"], ["5063673430036", 1, "loseaway"]]);
  }
});

test("another distributor's export still reads; the missing type is guessed out loud", () => {
  const { releases, warnings } = rowsToTransferReleases([
    ["UPC", "ISRC", "Название трека", "Исполнитель", "Дата релиза"],
    ["5063673430036", "RUA1H2509237", "loseaway", "Testy", "18.07.2025"]
  ]);
  assert.deepEqual([releases[0].title, releases[0].artist, releases[0].type, releases[0].tracks[0].artist], ["loseaway", "Testy", "Single", "Testy"]);
  assert.equal(warnings.length, 1);
});

test("validation catches bad codes, duplicates and missing fields", () => {
  const { releases, artistLinks } = rowsToTransferReleases(SHEET);
  const ok = validateTransferDraft({ previousDistributor: "Believe", releases, artistLinks, consent: true }, { requireConsent: true });
  assert.deepEqual(ok.errors, {});
  assert.deepEqual(ok.value?.releases, releases);

  const broken = structuredClone(releases);
  broken[0].upc = "5063827183567";
  broken[0].type = "LP";
  broken[0].tracks[1].isrc = broken[0].tracks[0].isrc;
  Object.assign(broken[1].tracks[0], { musicAuthors: "", lyricsAuthors: "", producer: "", language: "Эльфийский", clip: "0:15", copyrightShare: 140 });
  const bad = validateTransferDraft({ previousDistributor: "", releases: broken, artistLinks: [{ artist: "Testy", vk: "javascript:alert(1)" }] }, { requireConsent: true });
  assert.equal(bad.value, null);
  assert.deepEqual(
    Object.keys(bad.errors).sort(),
    ["artistLinks", "consent", "previousDistributor", "r0.t1.isrc", "r0.type", "r0.upc", "r1.t0.clip", "r1.t0.copyrightShare", "r1.t0.language", "r1.t0.lyricsAuthors", "r1.t0.musicAuthors", "r1.t0.producer"]
  );
});

test("rights: own values kept, empty ones follow the release date, wrong ones are caught", () => {
  const { releases } = rowsToTransferReleases(SHEET);
  const track = releases[1].tracks[0];
  assert.deepEqual([track.year, track.copyrightTotal, track.relatedTotal, track.rightsStart, track.musicAuthors], [2024, 90, 80, "2025-07-12", "Петров Пётр, Иванов Иван"]);
  const blank = structuredClone(releases);
  Object.assign(blank[1].tracks[0], { year: "", copyrightTotal: "", relatedTotal: "", rightsStart: "" });
  const filled = validateTransferDraft({ previousDistributor: "Believe", releases: blank }).value?.releases[1].tracks[0];
  assert.deepEqual([filled?.year, filled?.copyrightTotal, filled?.relatedTotal, filled?.rightsStart], [2025, 100, 100, "2025-07-18"]);
  Object.assign(blank[1].tracks[0], { year: "25", copyrightTotal: "40", relatedTotal: "0", rightsStart: "31.02.2025" });
  assert.deepEqual(Object.keys(validateTransferDraft({ previousDistributor: "Believe", releases: blank }).errors).sort(), ["r1.t0.copyrightTotal", "r1.t0.relatedTotal", "r1.t0.rightsStart", "r1.t0.year"]);
});

test("countries: three forms, other spellings understood, unknown names caught", () => {
  const check = (territories: string) => {
    const { releases } = rowsToTransferReleases(SHEET);
    releases[1].territories = territories;
    const { value, errors } = validateTransferDraft({ previousDistributor: "Believe", releases });
    return value?.releases[1].territories ?? errors["r1.territories"];
  };
  assert.equal(check("Весь мир"), "Все страны");
  assert.equal(check("россия; Белоруссия, KZ"), "Только: Россия, Беларусь, Казахстан");
  assert.equal(check("Все страны, кроме: США"), "Все страны, кроме: США");
  assert.equal(check("Все, кроме США"), "Все страны, кроме: США");
  assert.match(check("Только:"), /хотя бы одну/u);
  assert.match(check("Только: Россия, Нарния"), /Нарния/u);
});

test("UPC check digit, dates and languages", () => {
  assert.equal(upcLooksValid("5063827183566"), true);
  assert.equal(upcLooksValid("5063827183560"), false);
  assert.equal(cleanReleaseDate("3.10.25"), "2025-10-03");
  assert.equal(cleanReleaseDate("45933"), "2025-10-03");
  assert.equal(cleanReleaseDate("31.02.2025"), "");
  assert.equal(cleanReleaseDate("2999-01-01"), "");
  assert.equal(cleanLanguage("english"), "Английский (English)");
  assert.equal(cleanLanguage("Русский"), RU);
});

test("the filled-in file repeats the sheet cell for cell, «ПО КОД» always blank, and reads back the same", () => {
  const { releases, artistLinks } = rowsToTransferReleases(SHEET);
  const picked = request({ releases, artistLinks });
  const text = (row: unknown[]) => row.map((cell) => String(cell ?? ""));
  assert.deepEqual(buildTransferSheetRows([picked]).map(text), SHEET.slice(9).map((row) => text(row.map((cell, col) => (col === TRANSFER_CODE_COLUMN ? "" : cell)))));

  const back = readSheetRows(buildTransferSheet([picked]));
  assert.match(String(back[1][2]), /^Zvonko/u);
  assert.deepEqual(back[8].slice(0, 28).map((cell) => String(cell).trim()), [...TRANSFER_SHEET_COLUMNS]);
  assert.equal(back[9][14], "5063827183566");
  assert.deepEqual(rowsToTransferReleases(back), { releases, artistLinks, skipped: 0, warnings: [] });
});

test("odd characters don't break the file", () => {
  const { releases } = rowsToTransferReleases(SHEET);
  releases[1].title = `<A> & "B" $& ${String.fromCharCode(1)}`;
  const back = rowsToTransferReleases(readSheetRows(buildTransferSheet([request({ releases })])));
  assert.equal(back.releases[1].title, `<A> & "B" $&`);
});

test("the artist's blank sheet has the same columns, no rows and no distributor name", () => {
  const rows = readSheetRows(buildArtistTemplate());
  assert.deepEqual(rows[rows.length - 1].slice(0, 28).map((cell) => String(cell).trim()), [...TRANSFER_SHEET_COLUMNS]);
  assert.doesNotMatch(JSON.stringify(rows), /zvonko|звонко|gosilk/iu);
  assert.deepEqual(rowsToTransferReleases(rows), { releases: [], artistLinks: [], skipped: 0, warnings: [] });
});

test("the artist's sheet explains itself: a note, hints that fit Excel's limit and an example that passes our own check", () => {
  const book = XLSX.read(buildArtistTemplate(), { type: "buffer" });
  assert.deepEqual(book.SheetNames, ["Перенос релизов", "Список", "Пример"]);
  assert.match(String(book.Sheets["Перенос релизов"].J1.v), /^Как заполнить/u);
  for (const { hint, example } of Object.values(TRANSFER_HINTS)) assert.ok(sheetPrompt(hint, example).length <= 255, hint);
  const rows = XLSX.utils.sheet_to_json(book.Sheets["Пример"], { header: 1, raw: true, defval: "" }) as unknown[][];
  const { releases, warnings } = rowsToTransferReleases(rows);
  assert.deepEqual(warnings, []);
  assert.deepEqual(releases.map((r) => r.tracks.length), [1, 2, 1]);
  assert.deepEqual(validateTransferDraft({ previousDistributor: "Believe", releases }).errors, {});
});

test("a single and the album it is on may share an ISRC, tracks of one release may not", () => {
  const { releases } = rowsToTransferReleases(SHEET);
  releases[1].tracks[0].isrc = releases[0].tracks[0].isrc;
  assert.deepEqual(validateTransferDraft({ previousDistributor: "Believe", releases, consent: true }).errors, {});
  releases[0].tracks[1].isrc = releases[0].tracks[0].isrc;
  assert.deepEqual(Object.keys(validateTransferDraft({ previousDistributor: "Believe", releases, consent: true }).errors), ["r0.t1.isrc"]);
});

test("a UPC that lost its leading zero in Excel is restored; one UPC is found in any spelling", () => {
  const rows = structuredClone(SHEET);
  rows[11][14] = 36000291452;
  assert.equal(rowsToTransferReleases(rows).releases[1].upc, "036000291452");
  rows[11][14] = 36000291453;
  assert.equal(rowsToTransferReleases(rows).releases[1].upc, "36000291453");
  assert.deepEqual(upcForms("036000291452"), ["036000291452", "36000291452", "0036000291452"]);
});

test("releases are counted in Russian", () => {
  assert.deepEqual([1, 3, 5, 11, 12, 21, 22, 146].map(releasesCount), ["1 релиз", "3 релиза", "5 релизов", "11 релизов", "12 релизов", "21 релиз", "22 релиза", "146 релизов"]);
});

test("the progress bar: «Нужны правки» stays on the first step, a withdrawn or rejected request has none", () => {
  assert.deepEqual((["review", "changes", "sent", "transferring", "done", "rejected", "withdrawn"] as const).map(transferStep), [0, 0, 1, 2, 3, null, null]);
});

test("«Все релизы» shows only handed-over releases that did not arrive yet", () => {
  const release = (upc: string, over = {}) => ({ upc, title: `R${upc}`, artist: "Testy", releaseDate: "2025-10-03", tracks: [{ title: "T", artist: "Testy", isrc: "RUA1H2565940", producer: "secret" }], ...over });
  const requests = [
    request({ id: "sent", status: "sent", releases: [release("5063827183566"), release("5063673430036", { boundReleaseId: "r1" }), release("0123456789012")] as never }),
    request({ id: "moving", status: "transferring", releases: [release("5060000000017"), release("5063827183566")] as never }),
    request({ id: "back", status: "changes", history: [{ status: "sent", at: "", by: "admin", note: null }], releases: [release("5061111111118"), release("5062222222225", { skipped: { at: "", reason: "нет прав" } })] as never }),
    ...(["review", "changes", "rejected", "withdrawn", "done"] as const).map((status) => request({ id: status, status, releases: [release("5069999999999")] as never }))
  ];
  const shown = listTransferringReleases(requests, ["123456789012", null]);
  assert.deepEqual(shown.map((item) => [item.requestId, item.upc, item.status]), [["sent", "5063827183566", "sent"], ["moving", "5060000000017", "transferring"], ["back", "5061111111118", "changes"]]);
  assert.deepEqual(shown[0].tracks, [{ title: "T", artist: "Testy", isrc: "RUA1H2565940" }]);
});

test("«Не переносим»: out of Zvonko's file, not awaited, and the artist is told to leave it where it is", () => {
  const { releases } = rowsToTransferReleases(SHEET);
  const [first, second] = releases;
  const skipped = { at: "2026-12-28T10:00:00.000Z", reason: "нет прав" };
  assert.deepEqual(new Set(buildTransferSheetRows([request({ releases: [first, { ...second, skipped }] })]).map((row) => row[1])), new Set(["Ночь"]));
  // Sent again after a part arrived: only the rest goes to Zvonko.
  assert.deepEqual(buildTransferSheetRows([request({ releases: [{ ...first, boundReleaseId: "r1" }, second] })]).map((row) => row[1]), ["loseaway"]);

  assert.equal(isTransferArrived({ releases: [{ ...first, boundReleaseId: "r1" }, second] }), false);
  assert.equal(isTransferArrived({ releases: [{ ...first, skipped }] }), false);
  const here = request({ status: "transferring", releases: [{ ...first, boundReleaseId: "r1" }, { ...second, skipped }] });
  assert.equal(isTransferArrived(here), true);
  assert.match(transferHint(here), /Пока не снимайте/u);
  assert.match(transferHint({ ...here, status: "done" }), /можно снять.*Кроме «loseaway»/u);

  const contract = { signedAt: "2026-12-28T09:00:00.000Z" } as never;
  assert.equal(transferContractReleases({ releases: here.releases, contract }).length, 2);
  assert.equal(transferContractReleases({ releases: here.releases, contract: { signedAt: "2026-12-28T11:00:00.000Z" } as never }).length, 1);
});

test("«Это он?» asks only about a likely release", () => {
  const { releases } = rowsToTransferReleases(SHEET);
  const single = releases[1];
  const other = { upc: "5099999999999", title: "Loseaway!", artist: "TESTY, Гость", isrcs: [] as string[] };
  const upcs = (candidates: Array<typeof other>, release = single) => findTransferLookalikes(release, candidates).map((item) => item.upc);
  assert.deepEqual(upcs([other]), ["5099999999999"]);
  assert.deepEqual(upcs([{ ...other, artist: "Чужой" }]), []);
  assert.deepEqual(upcs([{ ...other, artist: "Чужой", isrcs: ["RUA1H2509237"] }]), ["5099999999999"]);
  assert.deepEqual(upcs([{ ...other, title: "Другое имя", isrcs: ["RUA1H2509237"] }]), ["5099999999999"]);
  // An album with the same recording is not the single.
  assert.deepEqual(upcs([{ ...other, title: "Альбом", isrcs: ["RUA1H2509237", "RUA1H2500001"] }]), []);
  assert.deepEqual(upcs([{ ...other, upc: "05063673430036" }]), []);
  assert.deepEqual(upcs([other, { ...other, upc: "5098888888888", isrcs: ["RUA1H2509237"] }]), ["5098888888888", "5099999999999"]);
});

import assert from "node:assert/strict";
import test from "node:test";

import type { gut_codes } from "@prisma/client";

import { describeGuts, hasOpenRelease, legacyBlocks, matchLegacyBlocks, parseGut, parseGutRange, readLegacySheet, sharesArtist, type MatchRelease } from "@/lib/gut/codes";
import { daysLeft, groupGuts } from "@/lib/gut/groups";
import { isGutFree, settleGut, type GutListRow } from "@/lib/gut/registry";
import { planSheetSync, siteCells } from "@/lib/gut/sheet";

const release = (id: string, artist: string, title: string, tracks: string[] = [title]): MatchRelease => ({
  id, artist, title, tracks: tracks.map((name, index) => ({ id: `${id}-${index + 1}`, title: name }))
});
const match = (rows: string[][], releases: MatchRelease[]) =>
  matchLegacyBlocks(legacyBlocks(readLegacySheet([["GUT", "Исполнитель ", "Название релиза"], ...rows]).rows), releases);

test("a code and a range are read however they were typed", () => {
  assert.equal(parseGut(" gut 200418 "), 200418);
  assert.equal(parseGut("200418"), null);
  assert.deepEqual(parseGutRange("GUT200171 - GUT 200417"), { from: 200171, to: 200417 });
  assert.equal(parseGutRange("GUT200006 - GUT300017"), null);
  assert.equal(describeGuts([200661, 200658, 200659]), "GUT200658–200659, GUT200661");
});

test("a line that announces a range is a heading, a nameless code met nowhere else is taken", () => {
  const sheet = readLegacySheet([["GUT"], ["GUT200001 - GUT200002", "", ""], ["GUT200001", "A", "One"], ["GUT200002", "B", "Two"], ["GUT200003", "", ""], ["GUT200001", "C", "Again"], ["ГУТ5", "", ""]]);
  assert.deepEqual(sheet.rows.map((row) => row.from), [200001, 200002, 200001, 200003]);
  assert.deepEqual(sheet.repeated, [200001]);
  assert.deepEqual(sheet.unreadable, [{ line: 7, text: "ГУТ5" }]);
});

test("an album as a range or line by line takes its tracks in order", () => {
  const album = release("r", "Лорис Манукян", "Песни", ["a", "b", "c"]);
  for (const rows of [[["GUT200001 - GUT200003", "Лорис Манукян", "Песни "]], [1, 2, 3].map((n) => [`GUT20000${n}`, "Лорис  Манукян", "песни"])]) {
    const [only, ...rest] = match(rows, [album]);
    assert.equal(rest.length, 0);
    assert.deepEqual(only!.tracks.map((track) => track.id), ["r-1", "r-2", "r-3"]);
  }
});

test("names whose number Google counted up still find the release", () => {
  assert.equal(sharesArtist("NABLOCKE 75", "NABLOCKE 69"), true);
  assert.equal(sharesArtist("STANN, lil jimme", "lil jimme feat. X"), true);
  assert.equal(sharesArtist("lil gyx", "lil jimme"), false);
  assert.equal(match([["GUT200639", "NABLOCKE 75", "DEATH MY HEART"]], [release("n", "NABLOCKE 69", "DEATH MY HEART")])[0]!.release?.id, "n");
});

test("anything doubtful stays unlinked with a reason", () => {
  const twice = match([["GUT200100", "T", "Марс"], ["GUT200101", "V", "Другое"], ["GUT200444", "T", "Марс"]], [release("m", "T", "Марс")]);
  assert.match(twice[0]!.issue!, /GUT200444/u);
  assert.match(twice[2]!.issue!, /GUT200100/u);
  assert.equal(twice[1]!.issue, null);
  assert.match(match([["GUT200001 - GUT200002", "T", "Марс"]], [release("m", "T", "Марс")])[0]!.issue!, /Кодов 2, а треков в релизе на сайте 1/u);
  assert.match(match([["GUT200001", "T", "Марс"]], [release("m", "Other", "Марс")])[0]!.issue!, /другого артиста/u);
  assert.match(match([["GUT200587", "", "Привычка"]], [])[0]!.issue!, /не указан артист/u);
});

const code = (number: number, over: Partial<gut_codes> = {}): gut_codes => ({
  number, code: `GUT${number}`, source: "release", status: "moderation", user_id: null, release_id: null, track_id: null, transfer_id: null,
  artist: "A", release_title: "R", track_title: "T", isrc: null, upc: null, in_zvonko: false, free_at: null, issue: null, note: null, history: [], sheet_row: null, sheet_keep: false,
  created_at: new Date(0), updated_at: new Date(0), ...over
});
const header = ["GUT", "Исполнитель", "Название релиза"];

test("a new code is added to the sheet, a known line follows the site", () => {
  const old = code(200001);
  const changed = code(200002, { sheet_row: siteCells(code(200002)), upc: "123" });
  const plan = planSheetSync([old, changed], [header, ["GUT200002", ...siteCells(code(200002))]]);
  assert.deepEqual(plan.append.map((item) => item.number), [200001]);
  assert.deepEqual(plan.update.map((item) => [item.row, item.code.number]), [[2, 200002]]);
  assert.equal(plan.differences.length, 0);
});

test("a line changed by hand is shown, not overwritten; so are deleted and strange lines", () => {
  const seen = siteCells(code(1));
  const plan = planSheetSync(
    [code(200001, { sheet_row: seen, artist: "New" }), code(200002, { sheet_row: seen }), code(200003, { sheet_keep: true, sheet_row: ["X", "Y"] })],
    [header, ["GUT200001", "By hand", "R", "T"], ["GUT200003", "X", "Y "], ["GUT200009", "Z", "Q"], ["GUT299999", "", ""]]
  );
  assert.deepEqual([plan.append.length, plan.update.length], [0, 0]);
  assert.deepEqual(plan.differences.map((item) => [item.number, item.kind]), [[200001, "changed"], [200002, "missing"], [200009, "unknown"], [299999, "unknown"]]);
  // A slip far ahead does not move the numbering.
  assert.equal(plan.maxNumber, 200009);
});

test("a heading with a single code does not stand in for the line of that code", () => {
  const plan = planSheetSync([code(200418, { sheet_keep: true, sheet_row: ["A", "R"] })], [header, ["GUT 200418", "", ""], ["GUT200418", "A", "R"]]);
  assert.equal(plan.differences.length, 0);
});

const DAY = 86_400_000;
const now = new Date("2027-01-10T12:00:00Z");
const site = (over: Record<string, unknown> = {}) => ({ id: "r", userId: "u", title: "R", performer: "A", feat: null, upc: null, status: "rejected", confirmed: true, roles: {}, tracks: [], ...over });

test("a release sent back keeps its number 30 days, one known to Zvonko for good", () => {
  const first = settleGut(site(), code(200700), now);
  assert.equal(first.status, "returned");
  assert.equal(first.free_at!.getTime() - now.getTime(), 30 * DAY);
  const waiting = code(200700, first);
  assert.equal(settleGut(site(), waiting, new Date(now.getTime() + 5 * DAY)).free_at, first.free_at);
  assert.equal(isGutFree(waiting, new Date(now.getTime() + 29 * DAY)), false);
  assert.equal(isGutFree(waiting, new Date(now.getTime() + 30 * DAY)), true);
  assert.equal(settleGut(site(), code(200700, { in_zvonko: true }), now).free_at, null);
});

test("a deleted release holds its number 180 days from the decision", () => {
  const roles = { deletionRequest: { status: "deleted", decidedAt: "2027-01-01T00:00:00.000Z" } };
  const settled = settleGut(site({ status: "approved", roles }), code(200700, { status: "shipped", in_zvonko: true }), now);
  assert.equal(settled.status, "removed");
  assert.equal(settled.free_at!.toISOString(), new Date(Date.parse("2027-01-01T00:00:00Z") + 180 * DAY).toISOString());
  assert.equal(daysLeft(settled.free_at!.toISOString(), now.getTime()), 171);
});

test("the register shows one line per release, transfer and album", () => {
  const row = (number: number, over: Partial<GutListRow>): GutListRow => ({ number, code: `GUT${number}`, source: "release", status: "moderation", releaseId: null, linked: false, freeAt: null, inZvonko: false, transferId: null, artist: "A", releaseTitle: "R", trackTitle: null, isrc: null, upc: null, issue: null, note: null, createdAt: "", history: [], ...over });
  const groups = groupGuts([
    ...[193, 194, 195, 196].map((n) => row(200000 + n, { source: "legacy", status: "legacy", releaseTitle: "Album" })),
    row(200300, { source: "legacy", status: "legacy", releaseTitle: "Album" }),
    row(200701, { linked: true, releaseId: "x" }), row(200703, { linked: true, releaseId: "x" }),
    row(200702, { status: "free" }),
    ...[1, 2, 3].map((n) => row(200800 + n, { source: "transfer", status: "transfer", transferId: "t", releaseTitle: `T${n}` }))
  ]);
  assert.deepEqual(groups.map((group) => group.codes), ["GUT200801–200803", "GUT200701, GUT200703", "GUT200702", "GUT200300", "GUT200193–200196"]);
  assert.equal(groups[0]!.title, "T1 и ещё 2");
});

test("the tab of releases that did not pass: only sent back ones, the nearest term first", async () => {
  const { matchStatus, sortByGutTerm } = await import("@/lib/admin-release-queries");
  const release = (status: string, confirmed = true) => ({ status, confirmed, upc: null, roles: {} });
  assert.equal(matchStatus(release("rejected"), "gut_waiting"), true);
  assert.equal(matchStatus(release("moderation"), "gut_waiting"), false);
  assert.equal(matchStatus({ ...release("approved"), upc: "5063466998422" }, "gut_waiting"), false);
  const gut = (freeAt: string | null, free = false) => ({ gut: { codes: "", freeAt, free, inZvonko: !freeAt } });
  const kept = gut(null), late = gut("2027-01-20T00:00:00.000Z"), soon = gut("2027-01-02T00:00:00.000Z"), gone = gut("2026-12-01T00:00:00.000Z", true);
  assert.deepEqual(sortByGutTerm([kept, late, gone, soon]), [gone, soon, late, kept]);
});

test("names with the legal name in brackets or with a bar are the same artist", () => {
  assert.equal(sharesArtist("NICK'", "NICK' (Фамилия Имя Отчество, Другая Фамилия)"), true);
  assert.equal(sharesArtist("ONE$, Two", "ONE$(Фамилия Имя Отчество), Two(Фамилия Имя"), true);
  assert.equal(sharesArtist("Three (1234567890)", "Three (Фамилия Имя)"), true);
  assert.equal(sharesArtist("AB, CD", "AB | CD"), true);
});

test("a release without an artist is recognised by the cabinet when its title is met twice", () => {
  const nameless = (id: string, title: string, owner: string, name = ""): MatchRelease => ({ ...release(id, "", title), owner: { id: owner, name } });
  const rows = [["GUT200098", "Артист А", "Сленг"], ["GUT200188", "Артист А", "Время"], ["GUT200287", "Артист Б", "Время"], ["GUT200030", "Артист В", "Никогда"], ["GUT200421", "Артист Г", "Никогда"]];
  const out = match(rows, [nameless("a", "Сленг", "u1"), nameless("b", "Время", "u1"), nameless("c", "Время", "u2", "Артист Б"), nameless("d", "Никогда", "u3", "Кабинет 3")]);
  assert.deepEqual(out.map((item) => item.release?.id ?? null), ["a", "b", "c", null, null]);
  assert.equal(out[0]!.byOwner, true);
  assert.match(out[3]!.issue!, /псевдоним в нём не записан. Кабинет: Кабинет 3/u);
  // Two artists of one cabinet with the same title: nobody gets it by luck twice.
  const both = match([...rows.slice(0, 2), ["GUT200500", "Артист А, X", "Другое"]], [nameless("a", "Сленг", "u1"), nameless("b", "Время", "u1"), nameless("b2", "Время", "u1")]);
  assert.match(both[1]!.issue!, /2 таких релиза/u);
});

test("a passport name in place of the stage name", () => {
  assert.equal(sharesArtist("Мария Примерова", "Примерова Мария Петровна, Другов Иван Иванович"), true);
  assert.equal(sharesArtist("Maria Primerova", "Мария Примерова"), true);
  assert.equal(sharesArtist("PRIMEROV", "Примеров Иван Иванович"), true);
  assert.equal(sharesArtist("PRIMEROV", "Примеров Иван"), false);
  const own = (id: string, artist: string, title: string, owner: string): MatchRelease => ({ ...release(id, artist, title), owner: { id: owner, name: "" } });
  const rows = [["GUT200001", "NICK", "Зима"], ["GUT200002", "NICK", "Лето"], ["GUT200003", "OTHER", "Лето"], ["GUT200004", "Лорис Примеров", "Осень"], ["GUT200005", "OTHER", "Весна"]];
  const site = [own("a", "Примеров Иван Иванович", "Зима", "u1"), own("b", "1", "Лето", "u1"), own("c", "Лорис Примеров", "Весна", "u2"), own("d", "Лорис Примеров", "Осень", "u2")];
  const out = match(rows, site);
  assert.deepEqual(out.map((item) => item.release?.id ?? null), ["a", "b", null, "d", null]);
  assert.match(out[4]!.issue!, /у другого артиста/u);
});

test("a release written track by track gives each track its own code", () => {
  const single: MatchRelease = { id: "s", artist: "NICK", title: "Лето", tracks: [{ id: "s1", title: "Лето" }, { id: "s2", title: "Лето (Slowed)" }] };
  const rows = [["GUT200312", "NICK", "Лето"], ["GUT200313", "NICK", "Лето(Slowed)"]];
  assert.deepEqual(match(rows, [single]).map((item) => item.tracks[0]?.id), ["s1", "s2"]);
  // Passport name: the two lines are the two titles that tell the cabinet.
  const passport: MatchRelease = { ...single, artist: "Примеров Иван Иванович", owner: { id: "u", name: "" } };
  assert.deepEqual(match(rows, [passport]).map((item) => [item.tracks[0]?.id, item.byOwner]), [["s1", true], ["s2", true]]);
  // Loaded again after the first track got its code.
  const half: MatchRelease = { ...single, tracks: [{ ...single.tracks[0]!, coded: true }, single.tracks[1]!] };
  assert.deepEqual(match(rows, [half]).map((item) => item.tracks[0]?.id), [undefined, "s2"]);
  // Two tracks of the same name: nobody can tell which.
  const same: MatchRelease = { ...single, tracks: [{ id: "x1", title: "Лето" }, { id: "x2", title: "Лето" }] };
  assert.match(match(rows, [same])[0]!.issue!, /Кодов 1, а треков в релизе на сайте 2/u);
});

test("an album track and a separate release of the same name are two releases, not a repeat", () => {
  const album = release("album", "NICK 69", "Альбом", ["Уровень", "Блики", "Пинта"]);
  const single = release("single", "NICK 69", "Блики");
  const rows = [["GUT200641", "NICK 77", "Уровень"], ["GUT200642", "NICK 78", "Блики"], ["GUT200643", "NICK 79", "Пинта"], ["GUT200645", "NICK 69", "Блики"]];
  assert.deepEqual(match(rows, [album, single]).map((item) => item.tracks[0]?.id), ["album-1", "album-2", "album-3", "single-1"]);
  // The separate one is not on the site: its code waits, the album has its own.
  const alone = match(rows, [album]);
  assert.equal(alone[1]!.tracks[0]?.id, "album-2");
  assert.match(alone[3]!.issue!, /ещё раз/u);
  // An album written twice: nothing tells which codes are in use.
  const twice = match([...rows.slice(0, 3), ["GUT200700", "NICK", "Уровень"], ["GUT200701", "NICK", "Блики"]], [album]);
  assert.match(twice[1]!.issue!, /ещё раз/u);
});

test("mixed up columns are put right, two releases on the site are shown to choose from", () => {
  const rows = [["GUT200647", "Лорис", "Танец"], ["GUT200648", "Париж", "Лорис"], ["GUT200650", "Лорис", "Огонь"], ["GUT200651", "Лорис", "Мост"]];
  const out = match(rows, [release("p", "Лорис", "Париж"), release("m1", "Лорис", "Мост"), release("m2", "Лорис", "Мост")]);
  assert.equal(out[1]!.release?.id, "p");
  assert.deepEqual([out[1]!.block.artist, out[1]!.block.title], ["Лорис", "Париж"]);
  assert.deepEqual(out[3]!.options?.map((option) => option.id), ["m1", "m2"]);
});

test("a title met once in the sheet and once on the site is enough for a passport name", () => {
  const passport = release("p", "Примеров Иван Иванович", "Песок");
  assert.deepEqual(match([["GUT200384", "NICK", "Песок"]], [passport]).map((item) => [item.release?.id, item.byOwner]), [["p", true]]);
  // Two lines with this title, or somebody's real stage name: a person decides.
  assert.equal(match([["GUT200384", "NICK", "Песок"], ["GUT200390", "OTHER", "Песок"]], [passport])[0]!.release, null);
  assert.equal(match([["GUT200384", "NICK", "Песок"]], [release("s", "Tripo", "Песок")])[0]!.release, null);
});

test("a question stays only while the site has a release without a code for it", () => {
  const line = { artist: "NICK", titles: ["Бункер", null] };
  const free = release("a", "NICK", "Бункер");
  assert.equal(hasOpenRelease(line, [free]), true);
  assert.equal(hasOpenRelease(line, [release("b", "Примеров Иван Иванович", "Бункер")]), true);
  assert.equal(hasOpenRelease(line, [release("c", "OTHER", "Бункер"), release("d", "NICK", "Другое")]), false);
  // The repeat got its release: the second code is left without a question.
  assert.equal(hasOpenRelease(line, [{ ...free, tracks: [{ ...free.tracks[0]!, coded: true }] }]), false);
});

import assert from "node:assert/strict";
import test from "node:test";

import * as XLSX from "xlsx";

import { buildShipment, groupShipments, moscowMonth, moscowYear, recordShipment, reportYears, type ShipmentRow } from "@/lib/moderation-report";
import { buildModerationReportXlsx } from "@/lib/moderation-report-xlsx";

const usage = (type: string, extra = {}) => ({ paymentUsage: { type, usedAt: "2026-12-01T00:00:00Z", ...extra } });
const build = (roles: unknown, merged = false) =>
  buildShipment({ release: { status: "moderating", roles, title: "Полночь", performer: "Алекс" }, releaseId: "r", merged });
const inWork = { lifecycleState: "moderation", moderationClaim: { adminId: "mod", adminName: "Мод", claimedAt: "2026-12-05T10:00:00Z" } };

const record = async (roles: unknown, approvedBy: string) => {
  const rows: Array<{ moderator_id: string; claimed_at: Date | null }> = [];
  const db = {
    moderator_access: { findUnique: async ({ where }: { where: { user_id: string } }) =>
      ["mod", "mod2"].includes(where.user_id) ? { user: { name: where.user_id } } : null },
    moderation_shipments: { create: async ({ data }: { data: (typeof rows)[number] }) => void rows.push(data) }
  } as never;
  await recordShipment(db, { release: { status: "moderating", roles, title: "Полночь" }, releaseId: "r", merged: false, approvedBy });
  return rows.map((item) => [item.moderator_id, item.claimed_at?.toISOString() ?? null]);
};

test("a release counts only for the moderator who took it to work and accepted it", async () => {
  const free = { lifecycleState: "moderation" };
  const byAdmin = { ...inWork, moderationClaim: { ...inWork.moderationClaim, adminId: "admin" } };
  assert.deepEqual(await record(inWork, "mod"), [["mod", "2026-12-05T10:00:00.000Z"]]);
  assert.deepEqual(await record(inWork, "admin"), []);
  assert.deepEqual(await record(inWork, "mod2"), []);
  assert.deepEqual(await record(free, "mod"), []);
  assert.deepEqual(await record(free, "admin"), []);
  assert.deepEqual(await record(byAdmin, "admin"), []);
  // A mark left from a round before the artist sent the release again does not count.
  assert.deepEqual(await record({ ...inWork, timeline: { submittedAt: "2026-12-06T10:00:00Z" } }, "mod"), []);
});

test("the payment is kept with its tariff or code, and an edit is marked", () => {
  assert.deepEqual([build(usage("subscription", { plan: "PRO" })).payment_type, build(usage("subscription", { plan: "PRO" })).payment_detail], ["subscription", "PRO"]);
  assert.equal(build(usage("partner_code", { partnerCode: "ICM10" })).payment_detail, "ICM10");
  assert.equal(build({}).payment_type, null);
  assert.equal(build({}).is_edit, false);
  assert.equal(build({}, true).is_edit, true);
  assert.equal(build({ timeline: { approvedAt: "2026-11-01T00:00:00Z" } }).is_edit, true);
});

const row = (id: string, at: string, over: Partial<ShipmentRow> = {}): ShipmentRow => ({
  id, release_id: id, moderator_id: "mod", moderator_name: "Мод", release_title: id, artist_name: null,
  payment_type: "standalone_payment", payment_detail: null, is_edit: false, claimed_at: null, shipped_at: new Date(at), ...over
});

test("months follow Moscow time, newest first, and edits are not counted as releases", () => {
  const months = groupShipments([
    row("a", "2026-11-30T21:30:00Z"),
    row("b", "2026-12-10T10:00:00Z", { payment_type: "subscription", payment_detail: "STANDARD" }),
    row("c", "2026-12-11T10:00:00Z", { payment_type: "partner_code", payment_detail: "ICM10" }),
    row("d", "2026-12-12T10:00:00Z", { is_edit: true }),
    row("e", "2026-11-30T20:59:00Z", { payment_type: null })
  ]);
  assert.deepEqual(months.map((month) => [month.title, month.releases, month.edits]), [["Декабрь", 3, 1], ["Ноябрь", 1, 0]]);
  assert.deepEqual(months[0]!.totals, [
    { group: "subscription", label: "По подписке", count: 1 }, { group: "paid", label: "Оплачены отдельно", count: 1 }, { group: "partner", label: "Код партнёра", count: 1 }
  ]);
  assert.deepEqual(months[0]!.rows.map((item) => [item.title, item.date, item.payment]), [
    ["d", "12.12", "Правка"], ["c", "11.12", "Код партнёра ICM10"], ["b", "10.12", "Подписка STANDARD"], ["a", "01.12", "Оплачен отдельно"]
  ]);
});

test("a failed record never breaks the approval", async () => {
  const original = console.error;
  console.error = () => {};
  try {
    await recordShipment({ moderator_access: { findUnique: async () => { throw new Error("down"); } } } as never, {
      release: { status: "moderating", roles: inWork, title: "x" }, releaseId: "r", merged: false, approvedBy: "mod"
    });
  } finally {
    console.error = original;
  }
});

test("the new year appears by itself at midnight in Moscow and the old one stays", () => {
  const first = new Date("2026-12-27T10:00:00Z");
  const before = new Date("2026-12-31T20:59:59Z");
  const after = new Date("2026-12-31T21:00:00Z");
  assert.deepEqual([reportYears(first, before), moscowYear(before), moscowMonth(before)], [[2026], 2026, 12]);
  assert.deepEqual([reportYears(first, after), moscowYear(after), moscowMonth(after)], [[2027, 2026], 2027, 1]);
  assert.deepEqual(reportYears(null, after), [2027]);
  assert.deepEqual(reportYears(first, new Date("2028-05-01T00:00:00Z")), [2028, 2027, 2026]);
});

test("each line says the day and from what to what hour the release was in work", () => {
  const lines = groupShipments([
    row("same", "2026-12-27T09:40:00Z", { claimed_at: new Date("2026-12-27T07:05:00Z") }),
    row("overnight", "2026-12-26T09:40:00Z", { claimed_at: new Date("2026-12-25T15:00:00Z") }),
    row("unknown", "2026-12-25T21:30:00Z")
  ])[0]!.rows;
  assert.deepEqual(lines.map((item) => [item.isoDate, item.weekday, item.from, item.to]), [
    ["2026-12-27", "вс", "10:05", "12:40"], ["2026-12-26", "сб", "25.12 18:00", "12:40"], ["2026-12-26", "сб", null, "00:30"]
  ]);
});

test("the Excel file has the month's lines in order, and the year adds totals", () => {
  const months = groupShipments([
    row("a", "2026-11-05T09:00:00Z"),
    row("b", "2026-12-10T09:00:00Z", { payment_type: "subscription", payment_detail: "PRO", claimed_at: new Date("2026-12-10T08:00:00Z") }),
    row("=c", "2026-12-11T09:00:00Z", { is_edit: true })
  ]);
  const read = (month: number | null, withModerator: boolean) =>
    XLSX.read(buildModerationReportXlsx({ months, year: 2026, month, owner: "Илья", withModerator }), { type: "buffer" });
  const table = (book: XLSX.WorkBook, name: string) => XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name]!, { header: 1, defval: "", raw: false });

  const december = read(12, false);
  assert.deepEqual(december.SheetNames, ["Декабрь"]);
  const lines = table(december, "Декабрь");
  assert.deepEqual(lines[3], ["№", "Дата", "День", "Взят в работу", "Отгружен", "Релиз", "Артист", "Как оплачен"]);
  assert.deepEqual(lines[4], ["1", "10.12.2026", "чт", "11:00", "12:00", "b", "", "Подписка PRO"]);
  assert.deepEqual([lines[5]![0], lines[5]![5], lines[5]![7]], ["", "=c", "Правка"]);

  const year = read(null, true);
  assert.deepEqual(year.SheetNames, ["Итоги года", "Ноябрь", "Декабрь"]);
  assert.deepEqual(table(year, "Итоги года").at(-1), ["За год", "1", "1", "0", "0", "0", "2", "1"]);
  assert.equal(table(year, "Декабрь")[4]!.at(-1), "Мод");
});

import assert from "node:assert/strict";
import test from "node:test";

import { earliestUploadStamp, resolveReleaseCreatedAt } from "@/lib/release-created-at";

const now = new Date("2026-12-26T12:00:00Z");
const upload = Date.UTC(2026, 2, 1);

test("recorded date wins", () => {
  const recorded = new Date("2026-02-02T00:00:00Z");
  assert.deepEqual(resolveReleaseCreatedAt({ recorded, files: [`/u/${upload}-a.jpg`], releaseDates: [], now }), { date: recorded, precision: "exact" });
});

test("the earliest upload stamp is used, a UPC is not taken for one", () => {
  const files = [`previews/u/${upload + 5000}-cover.jpg`, { track: `tracks/u/${upload}-a.wav`, upc: "5064136448230", other: "/1000000000000-x" }];
  assert.equal(earliestUploadStamp(files, now)?.getTime(), upload);
  assert.equal(resolveReleaseCreatedAt({ recorded: null, files, releaseDates: [], now })?.precision, "about");
});

test("an earlier sending to moderation beats a later file", () => {
  const sent = new Date("2026-01-10T00:00:00Z");
  assert.equal(resolveReleaseCreatedAt({ recorded: null, sentAt: [sent, null], files: [`/${upload}-a.jpg`], releaseDates: [], now })?.date, sent);
});

test("with no traces the past release date is only an upper bound; a future one says nothing", () => {
  assert.equal(resolveReleaseCreatedAt({ recorded: null, files: [], releaseDates: [new Date("2025-10-03")], now })?.precision, "before");
  assert.equal(resolveReleaseCreatedAt({ recorded: null, files: [], releaseDates: [new Date("2027-10-03")], now }), null);
});

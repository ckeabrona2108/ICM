import assert from "node:assert/strict";
import test from "node:test";

import { buildCoverImageSrcCandidates } from "../image-src";
import { isReleaseLive, releaseDayForLink, releaseLiveDate } from "../release-live-date";
import { restoredReleaseDates } from "../restored-release-dates";

const now = new Date("2026-12-26T12:00:00Z");
const safe = new Date("2026-12-31T00:00:00Z");
const empty = { startDate: "", preorderDate: "", rightsYear: "2026" };

test("a past release date fills the start, the preorder and the rights year", () => {
  assert.deepEqual(restoredReleaseDates("2024-05-17", empty, safe, now), {
    startDate: "2026-12-31",
    preorderDate: "2026-12-31",
    rightsYear: "2024"
  });
});

test("dates the artist already picked ahead and their own rights year stay", () => {
  assert.deepEqual(
    restoredReleaseDates("2024-05-17", { startDate: "2027-01-20", preorderDate: "2027-01-10", rightsYear: "2023" }, safe, now),
    { startDate: "2027-01-20", preorderDate: "2027-01-10" }
  );
  // A start left in the past moves; a preorder after the start is pulled back to it.
  assert.deepEqual(
    restoredReleaseDates("2024-05-17", { startDate: "2026-12-01", preorderDate: "2027-02-01", rightsYear: "2024" }, safe, now),
    { startDate: "2026-12-31", preorderDate: "2026-12-31" }
  );
});

test("today and a future release date change nothing", () => {
  assert.deepEqual(restoredReleaseDates("2026-12-26", empty, safe, now), {});
  assert.deepEqual(restoredReleaseDates("2027-01-15", empty, safe, now), {});
});

test("a restored release is out from its start, then keeps its own date", () => {
  const release = { date: new Date("2024-05-17T00:00:00Z"), startDate: new Date("2027-01-15T00:00:00Z") };
  assert.equal(isReleaseLive(release, now), false);
  assert.equal(releaseDayForLink(release, now), "2027-01-15");
  const later = new Date("2027-01-15T09:00:00Z");
  assert.equal(isReleaseLive(release, later), true);
  assert.equal(releaseDayForLink(release, later), "2024-05-17");
});

test("an ordinary release goes by its own date as before", () => {
  const release = { date: new Date("2027-01-15T00:00:00Z"), startDate: new Date("2027-01-15T00:00:00Z") };
  assert.equal(releaseLiveDate(release).getTime(), release.date.getTime());
  assert.equal(releaseDayForLink(release, now), "2027-01-15");
  assert.equal(releaseDayForLink({ ...release, startDate: null }, now), "2027-01-15");
});

test("a cover saved with a host in front opens from this site", () => {
  const path = "/api/uploads/object/previews/user-1/1796732546671-release-cover.png";
  for (const host of ["http://localhost:3000", "https://name.icecreammusic.net", "https://www.icecreammusic.net"]) {
    assert.deepEqual(buildCoverImageSrcCandidates(`${host}${path}`), [path]);
  }
  assert.deepEqual(buildCoverImageSrcCandidates("https://i.scdn.co/image/abc"), ["https://i.scdn.co/image/abc"]);
});

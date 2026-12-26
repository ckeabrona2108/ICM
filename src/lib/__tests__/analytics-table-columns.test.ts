import assert from "node:assert/strict";
import test from "node:test";

import { breakdownBlockedReason, sanitizeBreakdowns, toggleBreakdown } from "@/lib/analytics-table-columns";

const all = { platform: false, country: false };

test("country, platform and date are shown together; a listener column goes only with the date", () => {
  assert.deepEqual(toggleBreakdown(["country", "date"], "platform"), ["country", "platform", "date"]);
  assert.deepEqual(toggleBreakdown(["country", "platform", "date"], "age"), ["date", "age"]);
  assert.deepEqual(toggleBreakdown(["date", "age"], "gender"), ["date", "gender"]);
  assert.deepEqual(toggleBreakdown(["date", "age"], "country"), ["country", "date"]);
  assert.deepEqual(toggleBreakdown(["age"], "age"), []);
});

test("a request cannot ask for columns that are not counted together", () => {
  assert.deepEqual(sanitizeBreakdowns("release", ["country", "age", "gender", "x\"; DROP"], all), ["age"]);
  assert.deepEqual(sanitizeBreakdowns("track", ["country", "platform", "device"], all), ["platform"]);
  assert.deepEqual(sanitizeBreakdowns("release", ["device", "date"], { platform: true, country: false }), ["date"]);
  assert.ok(breakdownBlockedReason("track", "age", all));
  assert.equal(breakdownBlockedReason("release", "age", all), null);
});

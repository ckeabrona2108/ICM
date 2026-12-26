import assert from "node:assert/strict";
import test from "node:test";

import { ANALYTICS_BREAKDOWNS, sanitizeBreakdowns, tableSource, toggleBreakdown, type AnalyticsBreakdown } from "@/lib/analytics-table-columns";

const all = { platform: false, country: false };

test("switching a column on never switches another one off", () => {
  let picked: AnalyticsBreakdown[] = [];
  for (const key of ["gender", "country", "device", "platform", "os", "date", "age"] as const) picked = toggleBreakdown(picked, key);
  assert.deepEqual(picked, [...ANALYTICS_BREAKDOWNS]);
  assert.deepEqual(toggleBreakdown(picked, "device"), ANALYTICS_BREAKDOWNS.filter((key) => key !== "device"));
});

test("a request keeps every known column and drops the unknown ones", () => {
  assert.deepEqual(sanitizeBreakdowns(["age", "country", "gender", "x\"; DROP"]), ["country", "age", "gender"]);
});

test("whole report rows are read only for mixes the ready tables cannot answer", () => {
  assert.equal(tableSource("release", ["country", "platform", "date"], all), "report");
  assert.equal(tableSource("release", ["date", "age"], all), "audience");
  assert.equal(tableSource("release", ["age", "gender"], all), "detail");
  assert.equal(tableSource("total", ["platform", "device"], all), "detail");
  assert.equal(tableSource("release", ["device"], { platform: true, country: false }), "detail");
  assert.equal(tableSource("track", ["platform", "date"], { platform: true, country: false }), "track");
  assert.equal(tableSource("track", [], { platform: false, country: true }), "detail");
  assert.equal(tableSource("track", ["gender"], all), "detail");
});

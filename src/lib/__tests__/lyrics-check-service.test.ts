import assert from "node:assert/strict";
import test from "node:test";

import { formatRetryDate, moscowMonthBounds } from "../lyrics-check-service";

test("month bounds follow Moscow time and the retry date is the 1st", () => {
  // 31 Dec 22:30 UTC is already 1 Jan in Moscow.
  const { start, next } = moscowMonthBounds(new Date("2026-12-31T22:30:00Z"));
  assert.equal(start.toISOString(), "2026-12-31T21:00:00.000Z");
  assert.equal(formatRetryDate(next), "1 февраля");
  assert.equal(formatRetryDate(moscowMonthBounds(new Date("2026-12-21T10:00:00Z")).next), "1 января");
});

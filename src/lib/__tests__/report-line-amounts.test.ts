import assert from "node:assert/strict";
import test from "node:test";

import { distributeAmount } from "@/lib/report-line-amounts";

test("a damaged number in a report never hangs the distribution", { timeout: 2000 }, () => {
  assert.deepEqual(distributeAmount(10, [1, Number.NaN, 1]), [5, 0, 5]);
  assert.deepEqual(distributeAmount(10, [1, Number.POSITIVE_INFINITY]), [10, 0]);
  assert.deepEqual(distributeAmount(Number.NaN, [1, 2]), [0, 0]);
});

test("the lines add up to the total to the kopeck", () => {
  assert.deepEqual(distributeAmount(10, [1, 1, 1]).reduce((sum, value) => sum + Math.round(value * 100), 0), 1000);
});

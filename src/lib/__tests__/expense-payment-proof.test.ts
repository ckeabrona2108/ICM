import assert from "node:assert/strict";
import test from "node:test";

import { workingDaysDeadline } from "@/lib/expense-requests";
import { bankNameMatchesContract, effectiveReceiptState } from "@/lib/expense-requests-shared";

test("bank name must be the artist's own name from the contract", () => {
  const contract = "Вейв Алексей Петрович";
  assert.equal(bankNameMatchesContract("Алексей В.", contract), true);
  assert.equal(bankNameMatchesContract("Алексей Петрович В.", contract), true);
  assert.equal(bankNameMatchesContract("алексей в", contract), true);
  assert.equal(bankNameMatchesContract("Вейв Алексей Петрович", contract), true);
  assert.equal(bankNameMatchesContract("Иван С.", contract), false);
  assert.equal(bankNameMatchesContract("Алексей С.", contract), false);
  assert.equal(bankNameMatchesContract("Алексей", contract), false);
  assert.equal(bankNameMatchesContract("А. В.", contract), false);
  assert.equal(bankNameMatchesContract("Алексей Алексей", contract), false);
  assert.equal(bankNameMatchesContract("Пётр Ё.", "Ёлкин Пётр Иванович"), true);
});

test("3 working days to answer, weekends skipped (the holiday calendar is off site-wide)", () => {
  // Wednesday 24.12.2026 14:00 MSK → Thu 25, Fri 26, Mon 29 → end of 29.12 Moscow.
  assert.equal(workingDaysDeadline(new Date("2026-12-24T11:00:00Z")).toISOString(), "2026-12-29T20:59:59.000Z");
  // Wednesday 30.12 → Thu 31, Fri 1, Mon 4 (with HOLIDAYS_ENABLED the January holidays would be skipped too).
  assert.equal(workingDaysDeadline(new Date("2026-12-30T09:00:00Z")).toISOString(), "2027-01-04T20:59:59.000Z");
});

test("silence after the deadline counts as received", () => {
  const receipt = { state: "waiting" as const, confirmBy: "2026-12-29T20:59:59.000Z", at: null, note: null };
  assert.equal(effectiveReceiptState(receipt, new Date("2026-12-29T20:00:00Z")), "waiting");
  assert.equal(effectiveReceiptState(receipt, new Date("2026-12-29T21:00:00Z")), "auto_confirmed");
  assert.equal(effectiveReceiptState({ ...receipt, state: "disputed" }, new Date("2027-02-01T00:00:00Z")), "disputed");
  assert.equal(effectiveReceiptState(null), null);
});

import assert from "node:assert/strict";
import test from "node:test";

import { expensesForReport, parseLedger, settleExpenses, type PendingExpense } from "@/lib/artist-expenses";

const expense = (id: string, category: PendingExpense["category"], amount: number): PendingExpense => ({ id, category, amount, note: null, createdAt: "2026-12-01T00:00:00Z", adminId: "a" });

test("expenses smaller than the reward: all written off, the rest paid", () => {
  const s = settleExpenses({ reportId: "r", reward: 3766.1, carried: 0, pending: [expense("1", "advertising", 1000), expense("2", "legal", 250.5)] });
  assert.equal(s.charged, 1250.5);
  assert.equal(s.writtenOff, 1250.5);
  assert.equal(s.payable, 2515.6);
  assert.equal(s.closing, 0);
  assert.equal(s.charges.advertising, 1000);
});

test("the whole reward goes when the debt is bigger: 300 ₽ against 1 000 ₽ withholds 300, 700 carries on", () => {
  const s = settleExpenses({ reportId: "r", reward: 300, carried: 0, pending: [expense("1", "licenses", 1000)] });
  assert.equal(s.writtenOff, 300);
  assert.equal(s.payable, 0);
  assert.equal(s.closing, 700);
});

test("a small debt against a big quarter goes in full (7 000 ₽, 1 000 ₽ owed)", () => {
  const s = settleExpenses({ reportId: "r", reward: 7000, carried: 0, pending: [expense("1", "licenses", 1000)] });
  assert.equal(s.writtenOff, 1000);
  assert.equal(s.payable, 6000);
});

test("the admin's own sum wins, never above the reward or the debt; 0 takes nothing", () => {
  const base = { reportId: "r", reward: 300, carried: 0, pending: [expense("1", "licenses", 1500)] };
  assert.equal(settleExpenses({ ...base, override: 100 }).writtenOff, 100);
  assert.equal(settleExpenses({ ...base, override: 5000 }).writtenOff, 300);
  assert.equal(settleExpenses({ ...base, override: 0 }).writtenOff, 0);
  assert.equal(settleExpenses({ ...base, override: 0 }).closing, 1500);
  assert.equal(settleExpenses({ reportId: "r", reward: 7000, carried: 0, pending: [expense("1", "legal", 1000)], override: 4000 }).writtenOff, 1000);
});

test("carried debt across quarters, then a new request on top", () => {
  const q1 = settleExpenses({ reportId: "q1", reward: 300, carried: 0, pending: [expense("1", "licenses", 1500)] });
  const q2 = settleExpenses({ reportId: "q2", reward: 1000, carried: q1.closing, pending: [expense("2", "advertising", 500)] });
  assert.equal(q2.opening, 1200);
  assert.equal(q2.charged, 500);
  assert.equal(q2.writtenOff, 1000);
  assert.equal(q2.payable, 0);
  assert.equal(q2.closing, 700);
});

test("an agreed report keeps its frozen entry; a pending one shows what agreeing would do", () => {
  const ledger = parseLedger({ carried: 50, pending: [{ id: "x", category: "other", amount: 20 }], history: [{ reportId: "old", opening: 0, charges: { other: 10 }, charged: 10, writtenOff: 10, closing: 0, reward: 100, payable: 90 }] });
  assert.equal(expensesForReport(ledger, { id: "old", amount: 100, agreed: true }).payable, 90);
  assert.equal(expensesForReport(ledger, { id: "new", amount: 500, agreed: false }).writtenOff, 70);
  const withOverride = parseLedger({ carried: 1000, overrides: { next: 0, bad: -5 } });
  assert.equal(expensesForReport(withOverride, { id: "next", amount: 5000, agreed: false }).writtenOff, 0);
  assert.equal(expensesForReport(withOverride, { id: "other", amount: 5000, agreed: false }).writtenOff, 1000);
  assert.deepEqual(withOverride.overrides, { next: 0 });
  assert.equal(expensesForReport(ledger, { id: "legacy", amount: 500, agreed: true }).writtenOff, 0);
});

test("broken stored values are dropped", () => {
  const ledger = parseLedger({ carried: -5, pending: [{ id: "1", category: "bogus", amount: 5 }, { id: "2", category: "legal", amount: 0 }], history: "x" });
  assert.deepEqual(ledger, { carried: 0, pending: [], history: [] });
});

test("SBP phone is normalised to +7 and must be a mobile", async () => {
  const { normalizeSbpPhone } = await import("@/lib/expense-requests");
  assert.equal(normalizeSbpPhone("8 (900) 123-45-67"), "+79001234567");
  assert.equal(normalizeSbpPhone("+7 900 123 45 67"), "+79001234567");
  assert.equal(normalizeSbpPhone("9001234567"), "+79001234567");
  assert.equal(normalizeSbpPhone("+7 495 123 45 67"), null);
  assert.equal(normalizeSbpPhone("12345"), null);
});

test("recommended sum: average of the last two quarters less what is owed, three levels", async () => {
  const { computeExpenseAllowance } = await import("@/lib/expense-requests-shared");
  const ok = computeExpenseAllowance({ quarters: [{ label: "4", amount: 10000 }, { label: "3", amount: 8000 }, { label: "2", amount: 99999 }], owed: 1500 });
  assert.equal(ok.average, 9000);
  assert.equal(ok.recommended, 7500);
  assert.equal(ok.level, "ok");
  const low = computeExpenseAllowance({ quarters: [{ label: "4", amount: 500 }, { label: "3", amount: 330 }], owed: 0 });
  assert.equal(low.recommended, 400);
  assert.equal(low.level, "low");
  assert.equal(computeExpenseAllowance({ quarters: [{ label: "4", amount: 90 }], owed: 0 }).level, "none");
  assert.equal(computeExpenseAllowance({ quarters: [], owed: 0 }).level, "none");
  assert.equal(computeExpenseAllowance({ quarters: [{ label: "4", amount: 1000 }], owed: 5000 }).recommended, 0);
});

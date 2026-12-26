import assert from "node:assert/strict";
import test from "node:test";

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  addArtistExpense,
  addArtistExpenseInTx,
  expenseLineView,
  expensesForReport,
  expenseTitle,
  openExpenses,
  parseLedger,
  readArtistExpenses,
  removeArtistExpense,
  settleExpenses,
  settleExpensesOnAgree,
  undoExpensesOnDelete,
  type ExpenseLine,
  type PendingExpense
} from "@/lib/artist-expenses";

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

const named = (lines: ExpenseLine[]) => lines.map((line) => [expenseTitle(line.expense), line.withheld, line.left]);

test("the withheld sum says which expenses it went to, oldest first, and the carried debt keeps its number", () => {
  const request = { ...expense("a", "advertising", 1000), requestId: "req-a", requestNumber: 12, note: "Заявка артиста: Таргет в VK" };
  const ours = { ...expense("b", "production", 500), number: 1, note: "внутреннее" };
  const q1 = settleExpenses({ reportId: "q1", reward: 300, carried: 0, pending: [request, ours] });
  assert.deepEqual(named(q1.lines), [["Заявка № 12", 300, 700], ["Расход № 1", 0, 500]]);

  const ledger = parseLedger({ carried: q1.closing, pending: [], history: [q1] });
  const q2 = expensesForReport(ledger, { id: "q2", amount: 900, agreed: false });
  assert.deepEqual(named(q2.lines), [["Заявка № 12", 700, 0], ["Расход № 1", 200, 300]]);
  assert.equal(q2.lines.reduce((sum, line) => sum + line.withheld, 0), q2.writtenOff);
  assert.equal(q2.lines.reduce((sum, line) => sum + line.left, 0), q2.closing);

  // The artist reads his own words; a note written before «артист это увидит» stays in the admin.
  assert.equal(expenseLineView(q2.lines[0]).note, "Таргет в VK");
  assert.equal(expenseLineView(q2.lines[1]).note, null);
});

test("ledgers from before numbering: numbers in the order of adding, the breakdown is worked out", () => {
  const stored = {
    carried: 700,
    pending: [expense("c", "legal", 50)],
    history: [
      { reportId: "q1", opening: 0, charged: 1500, writtenOff: 300, closing: 1200, reward: 300, payable: 0, items: [{ ...expense("a", "advertising", 1000), requestId: "req-a" }, expense("b", "production", 500)] },
      { reportId: "q2", opening: 1200, charged: 0, writtenOff: 500, closing: 700, reward: 500, payable: 0, items: [] }
    ]
  };
  const ledger = parseLedger(stored, new Map([["req-a", 4]]));
  assert.deepEqual(named(ledger.history[1].lines), [["Заявка № 4", 500, 200], ["Расход № 1", 0, 500]]);
  assert.deepEqual(named(openExpenses(ledger)), [["Заявка № 4", 0, 200], ["Расход № 1", 0, 500], ["Расход № 2", 0, 50]]);
  // Saved and read again, or with the pending one removed: nobody's number moves or is reused.
  assert.deepEqual(parseLedger(JSON.parse(JSON.stringify(ledger))), ledger);
  assert.equal(parseLedger({ ...ledger, pending: [] }).lastNumber, 2);
});

test("a debt nobody can name is still counted, and named debts never exceed the carried sum", () => {
  const unnamed = expensesForReport(parseLedger({ carried: 50 }), { id: "r", amount: 500, agreed: false });
  assert.deepEqual(named(unnamed.lines), [["Остаток прошлых расходов", 50, 0]]);
  const trimmed = parseLedger({ carried: 100, restored: [expense("a", "other", 80), expense("b", "other", 70)] });
  assert.deepEqual(named(openExpenses(trimmed)), [["Расход № 1", 0, 30], ["Расход № 2", 0, 70]]);
});

/** One settings row per key, enough for the ledger functions. */
function settingsDb(rows: Record<string, unknown>) {
  const table = {
    findUnique: async ({ where }: { where: { key: string } }) => (where.key in rows ? { id: where.key, value_json: rows[where.key] } : null),
    upsert: async ({ where, create }: { where: { key: string }; create: { value_json: unknown } }) => void (rows[where.key] ??= create.value_json),
    update: async ({ where, data }: { where: { key: string }; data: { value_json: unknown } }) => void (rows[where.key] = JSON.parse(JSON.stringify(data.value_json)))
  };
  const db = { platform_settings: table, $executeRaw: async () => 0, $transaction: async (run: (tx: unknown) => unknown) => run(db) };
  return db as unknown as PrismaClient & Prisma.TransactionClient;
}

test("agree, delete the report, agree again: the expense keeps its number and is owed in full again", async () => {
  const db = settingsDb({ "expense_requests:u": [{ id: "r1" }, { id: "r2" }] });
  await addArtistExpenseInTx(db, { userId: "u", adminId: "adm", category: "advertising", amount: 1000, note: null, requestId: "r2" });
  await addArtistExpense(db, { userId: "u", adminId: "adm", category: "legal", amount: "200", note: "Договор" });
  const first = await settleExpensesOnAgree(db, { userId: "u", reportId: "q1", reward: 1100 });
  assert.deepEqual(named(first.lines), [["Заявка № 2", 1000, 0], ["Расход № 1", 100, 100]]);
  assert.equal(expenseLineView(first.lines[1]).note, "Договор");
  assert.deepEqual(named((await settleExpensesOnAgree(db, { userId: "u", reportId: "q2", reward: 40 })).lines), [["Расход № 1", 40, 60]]);

  assert.equal(await undoExpensesOnDelete(db, { userId: "u", reportId: "q1", adminId: "adm" }), 1100);
  const after = await readArtistExpenses(db, "u");
  assert.equal(after.carried, 1160);
  assert.deepEqual(named(openExpenses(after)), [["Заявка № 2", 0, 1000], ["Расход № 1", 0, 160]]);
  const again = await settleExpensesOnAgree(db, { userId: "u", reportId: "q1b", reward: 5000 });
  assert.deepEqual(named(again.lines), [["Заявка № 2", 1000, 0], ["Расход № 1", 160, 0]]);
  assert.equal(again.closing, 0);
});

test("a removed expense does not give its number to the next one", async () => {
  const db = settingsDb({});
  const one = await addArtistExpense(db, { userId: "u", adminId: "adm", category: "other", amount: 10 });
  await removeArtistExpense(db, { userId: "u", adminId: "adm", expenseId: one.pending[0].id });
  const two = await addArtistExpense(db, { userId: "u", adminId: "adm", category: "other", amount: 20 });
  assert.equal(two.pending[0].number, 2);
});

/** Expense kinds and ledger shapes, shared by the admin panel and the server (artist-expenses.ts). */
export const EXPENSE_CATEGORIES = ["advertising", "licenses", "production", "legal", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  advertising: "Расходы на рекламу",
  licenses: "Расходы на приобретение лицензии",
  production: "Расходы на производство",
  legal: "Расходы юридические",
  other: "Расходы на иные услуги"
};

export interface PendingExpense {
  id: string;
  category: ExpenseCategory;
  amount: number;
  note: string | null;
  createdAt: string;
  adminId: string | null;
  /** Set when the expense came from the artist's own request we paid. */
  requestId?: string | null;
  /** That request's number, the same one the artist sees in «Мои заявки». */
  requestNumber?: number | null;
  /** The number of an expense we added ourselves (requests have their own). Never reused. */
  number?: number | null;
  /** The note was written for the artist to read; older notes were promised to stay in the admin. */
  noteForArtist?: boolean;
}

/** One expense inside one report: how much of it was withheld there and what was left after. */
export interface ExpenseLine {
  /** null = a debt from before expenses were kept one by one. */
  expense: PendingExpense | null;
  withheld: number;
  left: number;
}

/** What the artist sees: «Заявка № 12», its kind, day, sum, and what this report took of it. */
export interface ExpenseLineView {
  id: string;
  title: string;
  kind: string | null;
  note: string | null;
  date: string | null;
  amount: number;
  withheld: number;
  left: number;
}

/** What one report did with the expenses: frozen when the artist agrees it. */
export interface ExpenseSettlement {
  reportId: string;
  opening: number;
  charges: Record<ExpenseCategory, number>;
  charged: number;
  writtenOff: number;
  closing: number;
  reward: number;
  payable: number;
  items: PendingExpense[];
  /** Which expenses the withheld sum went to, oldest first; what is left of each after it. */
  lines: ExpenseLine[];
  settledAt: string;
}

export interface ArtistExpenseLedger {
  /** Not yet withheld from earlier quarters. */
  carried: number;
  pending: PendingExpense[];
  history: ExpenseSettlement[];
  /** Expenses of deleted reports: still owed (inside `carried`), so they keep their names. */
  restored?: PendingExpense[];
  /** The last number given to an expense of ours, so a removed one is not given again. */
  lastNumber?: number;
  /**
   * The admin's own sum to withhold from a report not agreed yet (0 = take nothing this quarter);
   * without one the default share applies.
   */
  overrides?: Record<string, number>;
}

/** By default the whole debt is withheld, up to the whole reward of the quarter; the rest carries on. */
export function defaultWithholding(reward: number, due: number): number {
  return Math.max(0, Math.round(Math.min(due, reward) * 100) / 100);
}

/** Short names for lists; the act keeps the full ones. */
export const EXPENSE_CATEGORY_SHORT: Record<ExpenseCategory, string> = {
  advertising: "Реклама",
  licenses: "Лицензия",
  production: "Производство",
  legal: "Юридические услуги",
  other: "Другие услуги"
};

const REQUEST_NOTE_PREFIX = "Заявка артиста: ";

export function expenseTitle(expense: Pick<PendingExpense, "requestId" | "requestNumber" | "number"> | null): string {
  if (!expense) return "Остаток прошлых расходов";
  if (expense.requestId) return expense.requestNumber ? `Заявка № ${expense.requestNumber}` : "Заявка";
  return expense.number ? `Расход № ${expense.number}` : "Расход";
}

/** The note the artist may read: his own words from the request, or one the admin wrote for him. */
export function expenseNoteForArtist(expense: PendingExpense): string | null {
  if (!expense.note) return null;
  if (expense.requestId) return expense.note.startsWith(REQUEST_NOTE_PREFIX) ? expense.note.slice(REQUEST_NOTE_PREFIX.length) : null;
  return expense.noteForArtist ? expense.note : null;
}

export function expenseLineView(line: ExpenseLine): ExpenseLineView {
  const { expense } = line;
  return {
    id: expense?.id ?? "earlier",
    title: expenseTitle(expense),
    kind: expense ? EXPENSE_CATEGORY_SHORT[expense.category] : null,
    note: expense ? expenseNoteForArtist(expense) : null,
    date: expense?.createdAt ?? null,
    amount: expense?.amount ?? Math.round((line.withheld + line.left) * 100) / 100,
    withheld: line.withheld,
    left: line.left
  };
}

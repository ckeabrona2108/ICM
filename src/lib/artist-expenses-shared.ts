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
  settledAt: string;
}

export interface ArtistExpenseLedger {
  /** Not yet withheld from earlier quarters. */
  carried: number;
  pending: PendingExpense[];
  history: ExpenseSettlement[];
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

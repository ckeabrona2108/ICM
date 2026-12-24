import type { ExpenseCategory } from "@/lib/artist-expenses-shared";

export type ExpenseRequestStatus = "pending" | "approved" | "rejected" | "withdrawn";

export const EXPENSE_REQUEST_STATUS_LABEL: Record<ExpenseRequestStatus, string> = {
  pending: "На рассмотрении",
  approved: "Оплачено",
  rejected: "Отклонено",
  withdrawn: "Отозвано"
};

/** What the artist sees when he picks a kind of expense. */
export const EXPENSE_REQUEST_HINT: Record<ExpenseCategory, string> = {
  advertising: "Таргет, посевы, промо у блогеров",
  licenses: "Покупка бита, сэмпла, лицензии на трек",
  production: "Сведение, мастеринг, запись, клип, обложка",
  legal: "Юрист, регистрация прав, договоры",
  other: "Всё, что не подходит под остальное"
};

export interface ExpenseRequest {
  id: string;
  userId: string;
  category: ExpenseCategory;
  amount: number;
  purpose: string;
  /** SBP: whom we send the money to. */
  recipientName: string;
  phone: string;
  bankName: string;
  status: ExpenseRequestStatus;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  rejectionReason: string | null;
}

export type ExpenseAllowanceLevel = "ok" | "low" | "none";

export interface ExpenseAllowance {
  /** Net reward of the quarters counted, latest first (what the artist got, after our share). */
  quarters: Array<{ label: string; amount: number }>;
  average: number;
  /** Already owed to us: carried + expenses waiting + requests still open. */
  owed: number;
  /** Average quarter minus what is owed, rounded down to 100 ₽. */
  recommended: number;
  level: ExpenseAllowanceLevel;
}

export const EXPENSE_ALLOWANCE_QUARTERS = 2;
/** Below this the request is very likely declined; below LOW_FLOOR there is nothing to recommend. */
export const EXPENSE_ALLOWANCE_OK_FROM = 500;
export const EXPENSE_ALLOWANCE_LOW_FLOOR = 100;

/**
 * How much we would likely pay ahead: about one average quarter of the artist's own income
 * (the last two quarters with reports), less what he already owes us.
 */
export function computeExpenseAllowance(input: { quarters: Array<{ label: string; amount: number }>; owed: number }): ExpenseAllowance {
  const quarters = input.quarters.slice(0, EXPENSE_ALLOWANCE_QUARTERS).map((item) => ({ label: item.label, amount: Math.max(0, Math.round(item.amount * 100) / 100) }));
  const average = quarters.length ? Math.round((quarters.reduce((sum, item) => sum + item.amount, 0) / quarters.length) * 100) / 100 : 0;
  const owed = Math.max(0, Math.round(input.owed * 100) / 100);
  const recommended = Math.max(0, Math.floor((average - owed) / 100) * 100);
  const level: ExpenseAllowanceLevel =
    quarters.length === 0 || recommended < EXPENSE_ALLOWANCE_LOW_FLOOR ? "none" : recommended < EXPENSE_ALLOWANCE_OK_FROM ? "low" : "ok";
  return { quarters, average, owed, recommended, level };
}

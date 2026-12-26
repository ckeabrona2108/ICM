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

/** What the admin records when he marks a request paid: proof that the money went out. */
export interface ExpensePayment {
  /** The recipient's name as the bank showed it before sending, e.g. «Алексей В.». */
  bankShownName: string;
  /** SBP operation number (or the bank's payment id): the bank confirms the transfer by it. */
  operationId: string;
  receiptKey: string;
  receiptName: string;
  receiptType: string;
  paidAt: string;
}

/** The artist's answer to «деньги пришли?»; silence until confirmBy counts as received. */
export interface ExpenseReceipt {
  state: "waiting" | "confirmed" | "disputed" | "resolved";
  confirmBy: string;
  at: string | null;
  note: string | null;
}

export type ExpenseReceiptState = ExpenseReceipt["state"] | "auto_confirmed";

export const EXPENSE_RECEIPT_WORKING_DAYS = 3;

export const EXPENSE_RECEIPT_LABEL: Record<ExpenseReceiptState, string> = {
  waiting: "Ждём подтверждения получения",
  confirmed: "Артист подтвердил получение",
  auto_confirmed: "Получено (не оспорено в срок)",
  disputed: "Артист пишет, что деньги не пришли",
  resolved: "Разобрались: деньги получены"
};

/** The answer as it stands now: no answer after the deadline counts as received. */
export function effectiveReceiptState(receipt: ExpenseReceipt | null | undefined, now = new Date()): ExpenseReceiptState | null {
  if (!receipt) return null;
  if (receipt.state === "waiting" && new Date(receipt.confirmBy).getTime() <= now.getTime()) return "auto_confirmed";
  return receipt.state;
}

function nameTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/ё/gu, "е")
    .replace(/[.,]/gu, " ")
    .split(/\s+/u)
    .filter(Boolean);
}

/**
 * Whether the name the bank showed for the recipient is the artist's own name from the contract.
 * Banks show «Алексей В.», «Алексей Петрович В.» or the full name: every word must be one of the
 * contract's words, every single letter the first letter of one, each used once, with at least
 * one whole word — so «Иван С.» is not «Вейв Алексей Петрович».
 */
export function bankNameMatchesContract(bankShownName: string, contractName: string): boolean {
  const bank = nameTokens(bankShownName);
  const contract = nameTokens(contractName);
  if (bank.length < 2 || contract.length < 2) return false;
  const used = new Set<number>();
  let whole = 0;
  for (const token of bank) {
    const initial = token.length === 1;
    const index = contract.findIndex((word, i) => !used.has(i) && (initial ? word.startsWith(token) : word === token));
    if (index < 0) return false;
    used.add(index);
    if (!initial) whole += 1;
  }
  return whole >= 1;
}

export interface ExpenseRequest {
  id: string;
  /** 1, 2, 3… for this artist, in the order he sent them. */
  number: number;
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
  payment: ExpensePayment | null;
  receipt: ExpenseReceipt | null;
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

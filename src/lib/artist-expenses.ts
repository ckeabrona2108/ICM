/**
 * Our expenses on an artist (advertising, licences, production, legal, other services), withheld from
 * his quarter reports, like the "Дополнительные расходы Лицензиата" block of a licence act.
 *
 * The admin adds an expense on the artist's page; it waits as "pending". The first report the artist
 * agrees after that takes the pending ones: written off = min(reward, left from before + new ones),
 * the rest carries to the next quarter. The artist's balance gets reward − written off. Each agreed
 * report keeps its own frozen entry, so its act never changes later. Stored in platform_settings
 * `artist_expenses:<userId>`, no migration.
 */
import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  defaultWithholding,
  EXPENSE_CATEGORIES,
  type ArtistExpenseLedger,
  type ExpenseCategory,
  type ExpenseSettlement,
  type PendingExpense
} from "@/lib/artist-expenses-shared";

export * from "@/lib/artist-expenses-shared";

const key = (userId: string) => `artist_expenses:${userId}`;
const round = (value: number) => Math.round(value * 100) / 100;
const EMPTY: ArtistExpenseLedger = { carried: 0, pending: [], history: [] };

type Db = PrismaClient | Prisma.TransactionClient;

export class ArtistExpenseError extends Error {}

function isCategory(value: unknown): value is ExpenseCategory {
  return typeof value === "string" && (EXPENSE_CATEGORIES as readonly string[]).includes(value);
}

function num(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? round(parsed) : 0;
}

function parseExpense(value: unknown): PendingExpense | null {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (!raw || typeof raw.id !== "string" || !isCategory(raw.category)) return null;
  const amount = num(raw.amount);
  if (amount <= 0) return null;
  return {
    id: raw.id,
    category: raw.category,
    amount,
    note: typeof raw.note === "string" && raw.note.trim() ? raw.note.trim() : null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date(0).toISOString(),
    adminId: typeof raw.adminId === "string" ? raw.adminId : null,
    requestId: typeof raw.requestId === "string" ? raw.requestId : null
  };
}

function emptyCharges(): Record<ExpenseCategory, number> {
  return { advertising: 0, licenses: 0, production: 0, legal: 0, other: 0 };
}

function parseSettlement(value: unknown): ExpenseSettlement | null {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (!raw || typeof raw.reportId !== "string") return null;
  const charges = emptyCharges();
  const rawCharges = raw.charges && typeof raw.charges === "object" ? (raw.charges as Record<string, unknown>) : {};
  for (const category of EXPENSE_CATEGORIES) charges[category] = num(rawCharges[category]);
  return {
    reportId: raw.reportId,
    opening: num(raw.opening),
    charges,
    charged: num(raw.charged),
    writtenOff: num(raw.writtenOff),
    closing: num(raw.closing),
    reward: num(raw.reward),
    payable: num(raw.payable),
    items: Array.isArray(raw.items) ? raw.items.map(parseExpense).filter((item): item is PendingExpense => item !== null) : [],
    settledAt: typeof raw.settledAt === "string" ? raw.settledAt : new Date(0).toISOString()
  };
}

export function parseLedger(value: unknown): ArtistExpenseLedger {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (!raw) return { ...EMPTY, pending: [], history: [] };
  const overrides: Record<string, number> = {};
  const rawOverrides = raw.overrides && typeof raw.overrides === "object" && !Array.isArray(raw.overrides) ? (raw.overrides as Record<string, unknown>) : {};
  for (const [reportId, value] of Object.entries(rawOverrides)) {
    const amount = typeof value === "number" ? value : Number(value);
    if (Number.isFinite(amount) && amount >= 0) overrides[reportId] = round(amount);
  }
  return {
    carried: Math.max(0, num(raw.carried)),
    pending: Array.isArray(raw.pending) ? raw.pending.map(parseExpense).filter((item): item is PendingExpense => item !== null) : [],
    history: Array.isArray(raw.history) ? raw.history.map(parseSettlement).filter((item): item is ExpenseSettlement => item !== null) : [],
    ...(Object.keys(overrides).length ? { overrides } : {})
  };
}

/** The arithmetic of one quarter: what is withheld from this reward and what carries on. */
export function settleExpenses(input: {
  reportId: string;
  reward: number;
  carried: number;
  pending: PendingExpense[];
  /** The admin's sum for this report; undefined → the default share of the reward. */
  override?: number;
  at?: Date;
}): ExpenseSettlement {
  const charges = emptyCharges();
  for (const item of input.pending) charges[item.category] = round(charges[item.category] + item.amount);
  const charged = round(EXPENSE_CATEGORIES.reduce((sum, category) => sum + charges[category], 0));
  const opening = round(Math.max(0, input.carried));
  const reward = round(Math.max(0, input.reward));
  const due = round(opening + charged);
  const wanted = input.override === undefined ? defaultWithholding(reward, due) : Math.max(0, input.override);
  const writtenOff = round(Math.min(reward, due, wanted));
  return {
    reportId: input.reportId,
    opening,
    charges,
    charged,
    writtenOff,
    closing: round(opening + charged - writtenOff),
    reward,
    payable: round(reward - writtenOff),
    items: input.pending,
    settledAt: (input.at ?? new Date()).toISOString()
  };
}

/** Some test doubles and old clients have no settings table: then there are simply no expenses. */
function hasSettings(db: Db): boolean {
  return Boolean((db as { platform_settings?: unknown }).platform_settings);
}

export async function readArtistExpenses(db: Db, userId: string): Promise<ArtistExpenseLedger> {
  if (!hasSettings(db)) return parseLedger(null);
  const row = await db.platform_settings.findUnique({ where: { key: key(userId) }, select: { value_json: true } });
  return parseLedger(row?.value_json);
}

async function lockLedger(tx: Prisma.TransactionClient, userId: string, actorId: string | null): Promise<ArtistExpenseLedger> {
  const k = key(userId);
  await tx.platform_settings.upsert({
    where: { key: k },
    create: { id: randomUUID(), key: k, value_json: EMPTY as unknown as Prisma.InputJsonValue, updated_by_id: actorId },
    update: {}
  });
  await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${k} FOR UPDATE`;
  return readArtistExpenses(tx, userId);
}

async function saveLedger(tx: Prisma.TransactionClient, userId: string, ledger: ArtistExpenseLedger, actorId: string | null) {
  await tx.platform_settings.update({
    where: { key: key(userId) },
    data: { value_json: ledger as unknown as Prisma.InputJsonValue, updated_by_id: actorId }
  });
}

/**
 * The expenses as an act shows them for this report: the frozen entry of an agreed one, otherwise
 * what agreeing it now would do. Nothing at all → null (the act then prints zeros).
 */
export function expensesForReport(ledger: ArtistExpenseLedger, report: { id: string; amount: number; agreed: boolean }): ExpenseSettlement {
  const frozen = ledger.history.find((entry) => entry.reportId === report.id);
  if (frozen) return frozen;
  if (report.agreed) return settleExpenses({ reportId: report.id, reward: report.amount, carried: 0, pending: [] });
  return settleExpenses({ reportId: report.id, reward: report.amount, carried: ledger.carried, pending: ledger.pending, override: ledger.overrides?.[report.id] });
}

/** Inside the agree transaction: withholds the expenses from this reward; returns what to credit. */
export async function settleExpensesOnAgree(tx: Prisma.TransactionClient, params: { userId: string; reportId: string; reward: number }): Promise<ExpenseSettlement> {
  if (!hasSettings(tx)) return settleExpenses({ reportId: params.reportId, reward: params.reward, carried: 0, pending: [] });
  // Most artists never had an expense: no row, nothing to lock or write.
  const row = await tx.platform_settings.findUnique({ where: { key: key(params.userId) }, select: { id: true } });
  if (!row) return settleExpenses({ reportId: params.reportId, reward: params.reward, carried: 0, pending: [] });
  const ledger = await lockLedger(tx, params.userId, null);
  const already = ledger.history.find((entry) => entry.reportId === params.reportId);
  if (already) return already;
  const settlement = settleExpenses({ reportId: params.reportId, reward: params.reward, carried: ledger.carried, pending: ledger.pending, override: ledger.overrides?.[params.reportId] });
  // Nothing to withhold and nothing carried: no entry, the ledger stays as it was.
  if (settlement.charged === 0 && settlement.opening === 0) return settlement;
  const overrides = { ...(ledger.overrides ?? {}) };
  delete overrides[params.reportId];
  await saveLedger(tx, params.userId, { carried: settlement.closing, pending: [], history: [...ledger.history, settlement], overrides }, null);
  return settlement;
}

/**
 * Inside the delete transaction of an agreed report: what it withheld becomes owed again, the
 * expenses themselves stay. Returns the amount to give back to the balance on top of −reward.
 */
export async function undoExpensesOnDelete(tx: Prisma.TransactionClient, params: { userId: string; reportId: string; adminId: string }): Promise<number> {
  if (!hasSettings(tx)) return 0;
  const existing = await tx.platform_settings.findUnique({ where: { key: key(params.userId) }, select: { id: true } });
  if (!existing) return 0;
  const ledger = await lockLedger(tx, params.userId, params.adminId);
  const entry = ledger.history.find((item) => item.reportId === params.reportId);
  if (!entry) return 0;
  await saveLedger(
    tx,
    params.userId,
    { carried: round(ledger.carried + entry.writtenOff), pending: ledger.pending, history: ledger.history.filter((item) => item.reportId !== params.reportId), overrides: ledger.overrides },
    params.adminId
  );
  return entry.writtenOff;
}

/** Checks an expense the admin or an approved request brings: kind, sum, note. */
export function cleanExpenseInput(params: { category: unknown; amount: unknown; note?: unknown }): { category: ExpenseCategory; amount: number; note: string | null } {
  if (!isCategory(params.category)) throw new ArtistExpenseError("Выберите вид расхода.");
  const amount = num(typeof params.amount === "string" ? params.amount.replace(/\s/gu, "").replace(",", ".") : params.amount);
  if (amount <= 0) throw new ArtistExpenseError("Укажите сумму больше нуля.");
  if (amount > 10_000_000) throw new ArtistExpenseError("Сумма слишком большая.");
  const note = typeof params.note === "string" ? params.note.trim().slice(0, 300) : "";
  return { category: params.category, amount, note: note || null };
}

/** Inside a caller's transaction (an approved expense request writes its expense with its own state). */
export async function addArtistExpenseInTx(
  tx: Prisma.TransactionClient,
  params: { userId: string; adminId: string; category: ExpenseCategory; amount: number; note: string | null; requestId?: string | null }
): Promise<ArtistExpenseLedger> {
  const ledger = await lockLedger(tx, params.userId, params.adminId);
  const item: PendingExpense = {
    id: randomUUID(),
    category: params.category,
    amount: params.amount,
    note: params.note,
    createdAt: new Date().toISOString(),
    adminId: params.adminId,
    requestId: params.requestId ?? null
  };
  const next = { ...ledger, pending: [...ledger.pending, item] };
  await saveLedger(tx, params.userId, next, params.adminId);
  return next;
}

export async function addArtistExpense(
  prisma: PrismaClient,
  params: { userId: string; adminId: string; category: unknown; amount: unknown; note?: unknown }
): Promise<ArtistExpenseLedger> {
  const input = cleanExpenseInput(params);
  return prisma.$transaction((tx) => addArtistExpenseInTx(tx, { userId: params.userId, adminId: params.adminId, ...input }));
}

/** Only a pending expense can go: one already withheld belongs to an agreed act. */
export async function removeArtistExpense(prisma: PrismaClient, params: { userId: string; adminId: string; expenseId: string }): Promise<ArtistExpenseLedger> {
  return prisma.$transaction(async (tx) => {
    const ledger = await lockLedger(tx, params.userId, params.adminId);
    if (!ledger.pending.some((item) => item.id === params.expenseId)) throw new ArtistExpenseError("Этот расход уже удержан или удалён.");
    const next = { ...ledger, pending: ledger.pending.filter((item) => item.id !== params.expenseId) };
    await saveLedger(tx, params.userId, next, params.adminId);
    return next;
  });
}

/**
 * The admin's own sum to withhold from a report the artist has not agreed yet; null puts the
 * default share back. The act and the wallet show it at once; the agreement applies it.
 */
export async function setWithholdingOverride(
  prisma: PrismaClient,
  params: { userId: string; reportId: string; adminId: string; amount: unknown }
): Promise<ArtistExpenseLedger> {
  let amount: number | null = null;
  if (params.amount !== null && params.amount !== undefined && params.amount !== "") {
    amount = num(typeof params.amount === "string" ? params.amount.replace(/\s/gu, "").replace(",", ".") : params.amount);
    if (amount < 0) throw new ArtistExpenseError("Сумма не может быть отрицательной.");
  }
  return prisma.$transaction(async (tx) => {
    const ledger = await lockLedger(tx, params.userId, params.adminId);
    if (ledger.history.some((entry) => entry.reportId === params.reportId)) throw new ArtistExpenseError("Отчёт уже согласован — удержание по нему зафиксировано.");
    const overrides = { ...(ledger.overrides ?? {}) };
    if (amount === null) delete overrides[params.reportId];
    else overrides[params.reportId] = amount;
    const next = { ...ledger, overrides };
    await saveLedger(tx, params.userId, next, params.adminId);
    return next;
  });
}

// ---- The artist's own agreement of a report -------------------------------------------------
// Only a report the artist agreed himself in the cabinet carries his signature on the act. Reports
// agreed before this existed, admin credits and migrated balances have no entry and stay unsigned.

const agreementsKey = (userId: string) => `report_agreements:${userId}`;

export async function recordArtistAgreement(tx: Prisma.TransactionClient, params: { userId: string; reportId: string; at: Date }): Promise<void> {
  if (!hasSettings(tx)) return;
  const k = agreementsKey(params.userId);
  await tx.platform_settings.upsert({
    where: { key: k },
    create: { id: randomUUID(), key: k, value_json: {} as Prisma.InputJsonValue, updated_by_id: params.userId },
    update: {}
  });
  await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${k} FOR UPDATE`;
  const row = await tx.platform_settings.findUnique({ where: { key: k }, select: { value_json: true } });
  const current = row?.value_json && typeof row.value_json === "object" && !Array.isArray(row.value_json) ? (row.value_json as Record<string, unknown>) : {};
  await tx.platform_settings.update({
    where: { key: k },
    data: { value_json: { ...current, [params.reportId]: params.at.toISOString() } as Prisma.InputJsonValue, updated_by_id: params.userId }
  });
}

/** When the artist himself agreed this report in the cabinet; null if he never did. */
export async function readArtistAgreement(db: Db, params: { userId: string; reportId: string }): Promise<Date | null> {
  if (!hasSettings(db)) return null;
  const row = await db.platform_settings.findUnique({ where: { key: agreementsKey(params.userId) }, select: { value_json: true } }).catch(() => null);
  const value = row?.value_json && typeof row.value_json === "object" ? (row.value_json as Record<string, unknown>)[params.reportId] : null;
  const at = typeof value === "string" ? new Date(value) : null;
  return at && Number.isFinite(at.getTime()) ? at : null;
}

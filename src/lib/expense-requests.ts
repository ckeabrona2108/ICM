/**
 * An artist asks us to pay an expense for him (a beat, a licence, a video, a lawyer…). We look at the
 * request; if we pay it (by SBP, from our side, by hand) the admin clicks «Одобрить» and the sum
 * becomes an expense on the artist (artist-expenses.ts), withheld from his next agreed reports and
 * shown in the act. Declined or withdrawn → nothing happens. Stored in platform_settings
 * `expense_requests:<userId>`, no migration.
 */
import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import { ArtistExpenseError, addArtistExpenseInTx, cleanExpenseInput, readArtistExpenses } from "@/lib/artist-expenses";
import {
  EXPENSE_CATEGORY_LABEL,
  type ExpenseCategory
} from "@/lib/artist-expenses-shared";
import {
  EXPENSE_RECEIPT_WORKING_DAYS,
  bankNameMatchesContract,
  computeExpenseAllowance,
  effectiveReceiptState,
  type ExpenseAllowance,
  type ExpensePayment,
  type ExpenseReceipt,
  type ExpenseRequest,
  type ExpenseRequestStatus
} from "@/lib/expense-requests-shared";
import { isDayOff } from "@/lib/moderation-schedule";
import { listUserReports } from "@/lib/report-service";

export * from "@/lib/expense-requests-shared";

const PREFIX = "expense_requests:";
const key = (userId: string) => `${PREFIX}${userId}`;
export const EXPENSE_REQUEST_MIN = 100;
export const EXPENSE_REQUEST_MAX = 300_000;
export const EXPENSE_REQUEST_OPEN_LIMIT = 3;

type Db = PrismaClient | Prisma.TransactionClient;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : "";
}

function parseRequest(value: unknown, index: number): ExpenseRequest | null {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (!raw || typeof raw.id !== "string" || typeof raw.userId !== "string") return null;
  const status = raw.status;
  if (status !== "pending" && status !== "approved" && status !== "rejected" && status !== "withdrawn") return null;
  try {
    const clean = cleanExpenseInput({ category: raw.category, amount: raw.amount });
    return {
      id: raw.id,
      // Older requests have no stored number: the list is only appended to, so the place is the number.
      number: typeof raw.number === "number" && Number.isInteger(raw.number) && raw.number > 0 ? raw.number : index + 1,
      userId: raw.userId,
      category: clean.category,
      amount: clean.amount,
      purpose: text(raw.purpose, 500),
      recipientName: text(raw.recipientName, 120),
      phone: text(raw.phone, 20),
      bankName: text(raw.bankName, 80),
      status,
      createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date(0).toISOString(),
      decidedAt: typeof raw.decidedAt === "string" ? raw.decidedAt : null,
      decidedBy: typeof raw.decidedBy === "string" ? raw.decidedBy : null,
      rejectionReason: typeof raw.rejectionReason === "string" ? raw.rejectionReason : null,
      payment: parsePayment(raw.payment),
      receipt: parseReceipt(raw.receipt)
    };
  } catch {
    return null;
  }
}

function parsePayment(value: unknown): ExpensePayment | null {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (!raw || typeof raw.receiptKey !== "string" || typeof raw.operationId !== "string") return null;
  return {
    bankShownName: text(raw.bankShownName, 120),
    operationId: text(raw.operationId, 80),
    receiptKey: raw.receiptKey,
    receiptName: text(raw.receiptName, 160),
    receiptType: text(raw.receiptType, 60),
    paidAt: typeof raw.paidAt === "string" ? raw.paidAt : new Date(0).toISOString()
  };
}

function parseReceipt(value: unknown): ExpenseReceipt | null {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  const state = raw?.state;
  if (!raw || (state !== "waiting" && state !== "confirmed" && state !== "disputed" && state !== "resolved") || typeof raw.confirmBy !== "string") return null;
  return { state, confirmBy: raw.confirmBy, at: typeof raw.at === "string" ? raw.at : null, note: typeof raw.note === "string" ? raw.note : null };
}

const MSK_OFFSET_MS = 3 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** The end (23:59:59 Moscow) of the n-th working day after `from`, weekends and RU holidays skipped. */
export function workingDaysDeadline(from: Date, days = EXPENSE_RECEIPT_WORKING_DAYS): Date {
  const msk = new Date(from.getTime() + MSK_OFFSET_MS);
  let day = new Date(Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate()));
  let left = days;
  while (left > 0) {
    day = new Date(day.getTime() + DAY_MS);
    if (!isDayOff(day)) left -= 1;
  }
  return new Date(day.getTime() + DAY_MS - 1000 - MSK_OFFSET_MS);
}

/** Where an admin's payment receipt for this artist is kept (private storage). */
export const expenseReceiptPrefix = (userId: string) => `private/expense-receipts/${userId}/`;

function parseList(value: unknown): ExpenseRequest[] {
  return Array.isArray(value) ? value.map(parseRequest).filter((item): item is ExpenseRequest => item !== null) : [];
}

export async function listUserExpenseRequests(db: Db, userId: string): Promise<ExpenseRequest[]> {
  if (!(db as { platform_settings?: unknown }).platform_settings) return [];
  const row = await db.platform_settings.findUnique({ where: { key: key(userId) }, select: { value_json: true } });
  return parseList(row?.value_json).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * The recommended sum for a new request: an average of the artist's last two quarters (his own
 * net income; several reports of one quarter are added up), less what he owes us — withheld
 * expenses still to come and his other open requests.
 */
export async function expenseAllowanceFor(prisma: PrismaClient, userId: string, options: { excludeRequestId?: string } = {}): Promise<ExpenseAllowance> {
  const [reports, ledger, requests] = await Promise.all([
    listUserReports(prisma, userId, { strict: true }).catch(() => []),
    readArtistExpenses(prisma, userId),
    listUserExpenseRequests(prisma, userId)
  ]);
  const byQuarter = new Map<string, { label: string; amount: number; order: number }>();
  for (const report of reports) {
    if (report.lifecycleState === "changes_requested") continue;
    const end = new Date(report.periodEnd);
    const year = report.year ?? end.getUTCFullYear();
    const quarter = report.quarter ?? Math.floor(end.getUTCMonth() / 3) + 1;
    const k = `${year}-${quarter}`;
    const entry = byQuarter.get(k) ?? { label: `${quarter} квартал ${year}`, amount: 0, order: year * 10 + quarter };
    entry.amount += Number(report.amount) || 0;
    byQuarter.set(k, entry);
  }
  const quarters = [...byQuarter.values()].sort((a, b) => b.order - a.order).map(({ label, amount }) => ({ label, amount }));
  const open = requests.filter((item) => item.status === "pending" && item.id !== options.excludeRequestId).reduce((sum, item) => sum + item.amount, 0);
  const owed = ledger.carried + ledger.pending.reduce((sum, item) => sum + item.amount, 0) + open;
  return computeExpenseAllowance({ quarters, owed });
}

export interface AdminExpenseRequest extends ExpenseRequest {
  user: { id: string; name: string | null; email: string | null };
  /** What the artist already owes us: left from before + expenses waiting to be withheld. */
  owed: number;
  /** For an open request: what we would recommend without counting this request itself. */
  allowance: ExpenseAllowance | null;
}

/** All requests for the admin queue: open ones first, then the latest decisions. */
export async function listExpenseRequestsForAdmin(prisma: PrismaClient): Promise<AdminExpenseRequest[]> {
  const rows = await prisma.platform_settings.findMany({ where: { key: { startsWith: PREFIX } }, select: { key: true, value_json: true } });
  const requests = rows.flatMap((row) => parseList(row.value_json));
  const userIds = [...new Set(requests.map((item) => item.userId))];
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } });
  const byId = new Map(users.map((user) => [user.id, user]));
  const owed = new Map<string, number>();
  for (const userId of userIds) {
    const ledger = await readArtistExpenses(prisma, userId);
    owed.set(userId, Math.round((ledger.carried + ledger.pending.reduce((sum, item) => sum + item.amount, 0)) * 100) / 100);
  }
  const allowances = new Map<string, ExpenseAllowance>();
  for (const item of requests) {
    if (item.status === "pending") allowances.set(item.id, await expenseAllowanceFor(prisma, item.userId, { excludeRequestId: item.id }));
  }
  const rank = (status: ExpenseRequestStatus) => (status === "pending" ? 0 : 1);
  return requests
    .map((item) => ({ ...item, user: byId.get(item.userId) ?? { id: item.userId, name: null, email: null }, owed: owed.get(item.userId) ?? 0, allowance: allowances.get(item.id) ?? null }))
    .sort((a, b) => rank(a.status) - rank(b.status) || (a.status === "pending" ? a.createdAt.localeCompare(b.createdAt) : (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt)))
    .slice(0, 300);
}

async function lockList(tx: Prisma.TransactionClient, userId: string, actorId: string): Promise<ExpenseRequest[]> {
  const k = key(userId);
  await tx.platform_settings.upsert({ where: { key: k }, create: { id: randomUUID(), key: k, value_json: [], updated_by_id: actorId }, update: {} });
  await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${k} FOR UPDATE`;
  const row = await tx.platform_settings.findUnique({ where: { key: k }, select: { value_json: true } });
  return parseList(row?.value_json);
}

async function saveList(tx: Prisma.TransactionClient, userId: string, list: ExpenseRequest[], actorId: string) {
  await tx.platform_settings.update({ where: { key: key(userId) }, data: { value_json: list as unknown as Prisma.InputJsonValue, updated_by_id: actorId } });
}

/** A Russian mobile number as +7XXXXXXXXXX, or null. */
export function normalizeSbpPhone(value: unknown): string | null {
  const digits = typeof value === "string" ? value.replace(/\D/gu, "") : "";
  const national = digits.length === 11 && (digits.startsWith("7") || digits.startsWith("8")) ? digits.slice(1) : digits.length === 10 ? digits : null;
  return national && national.startsWith("9") ? `+7${national}` : null;
}

export async function createExpenseRequest(
  prisma: PrismaClient,
  params: { userId: string; category: unknown; amount: unknown; purpose: unknown; contractName: string; phone: unknown; bankName: unknown; consent: unknown }
): Promise<ExpenseRequest> {
  const input = cleanExpenseInput({ category: params.category, amount: params.amount });
  if (input.amount < EXPENSE_REQUEST_MIN) throw new ArtistExpenseError(`Минимальная сумма — ${EXPENSE_REQUEST_MIN} ₽.`);
  if (input.amount > EXPENSE_REQUEST_MAX) throw new ArtistExpenseError(`Максимальная сумма одной заявки — ${EXPENSE_REQUEST_MAX.toLocaleString("ru-RU")} ₽.`);
  const purpose = text(params.purpose, 500);
  if (purpose.length < 5) throw new ArtistExpenseError("Напишите, на что нужны деньги.");
  // Money goes only to the artist himself: the name is the one from his contract, not typed in.
  const recipientName = text(params.contractName, 120);
  if (recipientName.split(" ").length < 2) throw new ArtistExpenseError("В договоре не указано ФИО — напишите в поддержку.");
  const phone = normalizeSbpPhone(params.phone);
  if (!phone) throw new ArtistExpenseError("Укажите номер телефона для СБП, например +7 900 000-00-00.");
  const bankName = text(params.bankName, 80);
  if (bankName.length < 2) throw new ArtistExpenseError("Укажите банк получателя.");
  if (params.consent !== true) throw new ArtistExpenseError("Подтвердите, что сумма будет удержана из ваших будущих начислений.");

  return prisma.$transaction(async (tx) => {
    const list = await lockList(tx, params.userId, params.userId);
    if (list.filter((item) => item.status === "pending").length >= EXPENSE_REQUEST_OPEN_LIMIT) {
      throw new ArtistExpenseError(`Открытых заявок может быть не больше ${EXPENSE_REQUEST_OPEN_LIMIT}. Дождитесь решения по ним.`);
    }
    const request: ExpenseRequest = {
      id: randomUUID(),
      number: Math.max(0, ...list.map((item) => item.number)) + 1,
      userId: params.userId,
      category: input.category,
      amount: input.amount,
      purpose,
      recipientName,
      phone,
      bankName,
      status: "pending",
      createdAt: new Date().toISOString(),
      decidedAt: null,
      decidedBy: null,
      rejectionReason: null,
      payment: null,
      receipt: null
    };
    await saveList(tx, params.userId, [...list, request], params.userId);
    return request;
  });
}

async function decide(
  prisma: PrismaClient,
  params: {
    userId: string;
    requestId: string;
    actorId: string;
    from: ExpenseRequestStatus[];
    to: ExpenseRequestStatus;
    reason?: string | null;
    extra?: Partial<Pick<ExpenseRequest, "payment" | "receipt">>;
    onApprove?: (tx: Prisma.TransactionClient, request: ExpenseRequest) => Promise<void>;
  }
): Promise<ExpenseRequest> {
  return prisma.$transaction(async (tx) => {
    const list = await lockList(tx, params.userId, params.actorId);
    const request = list.find((item) => item.id === params.requestId);
    if (!request) throw new ArtistExpenseError("Заявка не найдена.");
    if (!params.from.includes(request.status)) throw new ArtistExpenseError("По этой заявке уже есть решение.");
    const next: ExpenseRequest = { ...request, status: params.to, decidedAt: new Date().toISOString(), decidedBy: params.actorId, rejectionReason: params.reason ?? null, ...params.extra };
    if (params.onApprove) await params.onApprove(tx, next);
    await saveList(tx, params.userId, list.map((item) => (item.id === request.id ? next : item)), params.actorId);
    return next;
  });
}

/** We paid it: the sum becomes an expense withheld from the artist's next agreed reports. */
export async function approveExpenseRequest(
  prisma: PrismaClient,
  params: {
    userId: string;
    requestId: string;
    adminId: string;
    bankShownName: unknown;
    operationId: unknown;
    receipt: { key?: unknown; name?: unknown; type?: unknown } | null | undefined;
    now?: Date;
  }
): Promise<ExpenseRequest> {
  const current = (await listUserExpenseRequests(prisma, params.userId)).find((item) => item.id === params.requestId);
  if (!current) throw new ArtistExpenseError("Заявка не найдена.");
  const bankShownName = text(params.bankShownName, 120);
  if (!bankNameMatchesContract(bankShownName, current.recipientName)) {
    throw new ArtistExpenseError(`Имя получателя в банке «${bankShownName || "—"}» не совпадает с договором (${current.recipientName}). Переводить нельзя: деньги идут только самому артисту.`);
  }
  const operationId = text(params.operationId, 80);
  if (!/^[\p{L}\p{N}-]{6,80}$/u.test(operationId.replace(/\s/gu, ""))) throw new ArtistExpenseError("Укажите номер операции из чека (СБП или банка).");
  const receiptKey = typeof params.receipt?.key === "string" ? params.receipt.key : "";
  if (!receiptKey.startsWith(expenseReceiptPrefix(params.userId))) throw new ArtistExpenseError("Прикрепите чек об оплате.");
  const now = params.now ?? new Date();
  const payment: ExpensePayment = {
    bankShownName,
    operationId: operationId.replace(/\s/gu, ""),
    receiptKey,
    receiptName: text(params.receipt?.name, 160) || "Чек",
    receiptType: text(params.receipt?.type, 60) || "application/octet-stream",
    paidAt: now.toISOString()
  };
  const receipt: ExpenseReceipt = { state: "waiting", confirmBy: workingDaysDeadline(now).toISOString(), at: null, note: null };
  return decide(prisma, {
    userId: params.userId,
    requestId: params.requestId,
    actorId: params.adminId,
    from: ["pending"],
    to: "approved",
    extra: { payment, receipt },
    onApprove: async (tx, request) => {
      await addArtistExpenseInTx(tx, {
        userId: request.userId,
        adminId: params.adminId,
        category: request.category,
        amount: request.amount,
        note: `Заявка артиста: ${request.purpose}`.slice(0, 300),
        requestId: request.id,
        requestNumber: request.number
      });
    }
  });
}

export function rejectExpenseRequest(prisma: PrismaClient, params: { userId: string; requestId: string; adminId: string; reason: unknown }): Promise<ExpenseRequest> {
  const reason = text(params.reason, 400);
  if (reason.length < 3) throw new ArtistExpenseError("Напишите причину отказа — артист её увидит.");
  return decide(prisma, { userId: params.userId, requestId: params.requestId, actorId: params.adminId, from: ["pending"], to: "rejected", reason });
}

/** The artist answers «деньги пришли?»: only while waiting and before the deadline. */
export async function answerExpenseReceipt(
  prisma: PrismaClient,
  params: { userId: string; requestId: string; received: boolean; note?: unknown; now?: Date }
): Promise<ExpenseRequest> {
  const now = params.now ?? new Date();
  const note = text(params.note, 400);
  if (!params.received && note.length < 3) throw new ArtistExpenseError("Опишите, что не так: например, какой банк и что видно в истории операций.");
  return prisma.$transaction(async (tx) => {
    const list = await lockList(tx, params.userId, params.userId);
    const request = list.find((item) => item.id === params.requestId);
    if (!request || request.status !== "approved" || !request.receipt) throw new ArtistExpenseError("Заявка не найдена.");
    const state = effectiveReceiptState(request.receipt, now);
    if (state === "auto_confirmed") throw new ArtistExpenseError("Срок подтверждения прошёл, перевод считается полученным. Если что-то не так — напишите в поддержку и приложите выписку банка.");
    if (state !== "waiting") throw new ArtistExpenseError("Ответ по этой заявке уже есть.");
    const next: ExpenseRequest = { ...request, receipt: { ...request.receipt, state: params.received ? "confirmed" : "disputed", at: now.toISOString(), note: params.received ? null : note } };
    await saveList(tx, params.userId, list.map((item) => (item.id === request.id ? next : item)), params.userId);
    return next;
  });
}

/** The admin closed a «не пришло»: the money was found (bank statement, the artist re-checked…). */
export async function resolveExpenseDispute(prisma: PrismaClient, params: { userId: string; requestId: string; adminId: string; note: unknown }): Promise<ExpenseRequest> {
  const note = text(params.note, 400);
  if (note.length < 3) throw new ArtistExpenseError("Напишите, чем закончилось: артист это увидит.");
  return prisma.$transaction(async (tx) => {
    const list = await lockList(tx, params.userId, params.adminId);
    const request = list.find((item) => item.id === params.requestId);
    if (!request?.receipt || request.receipt.state !== "disputed") throw new ArtistExpenseError("Спора по этой заявке нет.");
    const next: ExpenseRequest = { ...request, receipt: { ...request.receipt, state: "resolved", at: new Date().toISOString(), note: `${request.receipt.note ?? ""}\nОтвет: ${note}`.trim() } };
    await saveList(tx, params.userId, list.map((item) => (item.id === request.id ? next : item)), params.adminId);
    return next;
  });
}

export function withdrawExpenseRequest(prisma: PrismaClient, params: { userId: string; requestId: string }): Promise<ExpenseRequest> {
  return decide(prisma, { userId: params.userId, requestId: params.requestId, actorId: params.userId, from: ["pending"], to: "withdrawn" });
}

export function expenseRequestTitle(request: Pick<ExpenseRequest, "category" | "number">): string {
  return `Заявка № ${request.number} · ${EXPENSE_CATEGORY_LABEL[request.category as ExpenseCategory]}`;
}

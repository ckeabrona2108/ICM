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
import { computeExpenseAllowance, type ExpenseAllowance, type ExpenseRequest, type ExpenseRequestStatus } from "@/lib/expense-requests-shared";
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

function parseRequest(value: unknown): ExpenseRequest | null {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (!raw || typeof raw.id !== "string" || typeof raw.userId !== "string") return null;
  const status = raw.status;
  if (status !== "pending" && status !== "approved" && status !== "rejected" && status !== "withdrawn") return null;
  try {
    const clean = cleanExpenseInput({ category: raw.category, amount: raw.amount });
    return {
      id: raw.id,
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
      rejectionReason: typeof raw.rejectionReason === "string" ? raw.rejectionReason : null
    };
  } catch {
    return null;
  }
}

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
  params: { userId: string; category: unknown; amount: unknown; purpose: unknown; recipientName: unknown; phone: unknown; bankName: unknown; consent: unknown }
): Promise<ExpenseRequest> {
  const input = cleanExpenseInput({ category: params.category, amount: params.amount });
  if (input.amount < EXPENSE_REQUEST_MIN) throw new ArtistExpenseError(`Минимальная сумма — ${EXPENSE_REQUEST_MIN} ₽.`);
  if (input.amount > EXPENSE_REQUEST_MAX) throw new ArtistExpenseError(`Максимальная сумма одной заявки — ${EXPENSE_REQUEST_MAX.toLocaleString("ru-RU")} ₽.`);
  const purpose = text(params.purpose, 500);
  if (purpose.length < 5) throw new ArtistExpenseError("Напишите, на что нужны деньги.");
  const recipientName = text(params.recipientName, 120);
  if (recipientName.split(" ").length < 2) throw new ArtistExpenseError("Укажите ФИО получателя.");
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
      rejectionReason: null
    };
    await saveList(tx, params.userId, [...list, request], params.userId);
    return request;
  });
}

async function decide(
  prisma: PrismaClient,
  params: { userId: string; requestId: string; actorId: string; from: ExpenseRequestStatus[]; to: ExpenseRequestStatus; reason?: string | null; onApprove?: (tx: Prisma.TransactionClient, request: ExpenseRequest) => Promise<void> }
): Promise<ExpenseRequest> {
  return prisma.$transaction(async (tx) => {
    const list = await lockList(tx, params.userId, params.actorId);
    const request = list.find((item) => item.id === params.requestId);
    if (!request) throw new ArtistExpenseError("Заявка не найдена.");
    if (!params.from.includes(request.status)) throw new ArtistExpenseError("По этой заявке уже есть решение.");
    const next: ExpenseRequest = { ...request, status: params.to, decidedAt: new Date().toISOString(), decidedBy: params.actorId, rejectionReason: params.reason ?? null };
    if (params.onApprove) await params.onApprove(tx, next);
    await saveList(tx, params.userId, list.map((item) => (item.id === request.id ? next : item)), params.actorId);
    return next;
  });
}

/** We paid it: the sum becomes an expense withheld from the artist's next agreed reports. */
export function approveExpenseRequest(prisma: PrismaClient, params: { userId: string; requestId: string; adminId: string }): Promise<ExpenseRequest> {
  return decide(prisma, {
    userId: params.userId,
    requestId: params.requestId,
    actorId: params.adminId,
    from: ["pending"],
    to: "approved",
    onApprove: async (tx, request) => {
      await addArtistExpenseInTx(tx, {
        userId: request.userId,
        adminId: params.adminId,
        category: request.category,
        amount: request.amount,
        note: `Заявка артиста: ${request.purpose}`.slice(0, 300),
        requestId: request.id
      });
    }
  });
}

export function rejectExpenseRequest(prisma: PrismaClient, params: { userId: string; requestId: string; adminId: string; reason: unknown }): Promise<ExpenseRequest> {
  const reason = text(params.reason, 400);
  if (reason.length < 3) throw new ArtistExpenseError("Напишите причину отказа — артист её увидит.");
  return decide(prisma, { userId: params.userId, requestId: params.requestId, actorId: params.adminId, from: ["pending"], to: "rejected", reason });
}

export function withdrawExpenseRequest(prisma: PrismaClient, params: { userId: string; requestId: string }): Promise<ExpenseRequest> {
  return decide(prisma, { userId: params.userId, requestId: params.requestId, actorId: params.userId, from: ["pending"], to: "withdrawn" });
}

export function expenseRequestTitle(request: Pick<ExpenseRequest, "category">): string {
  return EXPENSE_CATEGORY_LABEL[request.category as ExpenseCategory];
}

/**
 * Sending the reports of one finance import to their artists: the cabinet notice, Telegram/VK and
 * an email with the act PDF, for every report the import created. Mail goes slowly (the SMTP plan
 * allows 100 letters an hour for the whole site), so it runs in the background and every result is
 * stored in platform_settings: the admin sees who got what, and a restart picks up where it stopped.
 */
import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import { expensesForReport, readArtistExpenses } from "@/lib/artist-expenses";
import { notifyUserReportReady } from "@/lib/report-service";

export type ImportMailStatus = "sent" | "no_email" | "failed" | "skipped";

export interface ImportMailEntry {
  status: ImportMailStatus;
  at: string;
  attempts: number;
  note?: string;
}

interface MailingState {
  startedAt: string;
  startedBy: string;
  finishedAt: string | null;
  tickAt: string | null;
  stopped: boolean;
  entries: Record<string, ImportMailEntry>;
}

export interface ImportMailingRow {
  reportId: string;
  userId: string;
  name: string | null;
  email: string | null;
  quarterLabel: string;
  amount: number;
  withheld: number;
  payable: number;
  reportStatus: "ready" | "agreed" | "missing";
  mail: ImportMailEntry | null;
}

export interface ImportMailingView {
  importId: string;
  fileName: string;
  importStatus: string;
  rows: ImportMailingRow[];
  totals: { reports: number; amount: number; withheld: number; payable: number; sent: number; noEmail: number; failed: number; skipped: number; waiting: number };
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  stopped: boolean;
  /** Rough end of the mailing at the current pace, while letters are still waiting. */
  etaAt: string | null;
}

/** About 50 letters an hour: room is left for the site's own mail within the plan's 100. */
export const MAIL_PACE_MS = Number(process.env.FINANCE_IMPORT_MAIL_PACE_MS) || 72_000;
const RETRY_AFTER_FAIL_MS = Number(process.env.FINANCE_IMPORT_MAIL_RETRY_MS) || 10 * 60_000;
const MAX_ATTEMPTS = 3;
const STALE_TICK_MS = 5 * 60_000;

const key = (importId: string) => `finance_import_mailing:${importId}`;
const round = (value: number) => Math.round(value * 100) / 100;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Loops running in this process, so a second click or a page refresh never starts another. */
const running = new Set<string>();

export class ImportMailingError extends Error {}

function parseState(value: unknown): MailingState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const entries: Record<string, ImportMailEntry> = {};
  const rawEntries = raw.entries && typeof raw.entries === "object" ? (raw.entries as Record<string, Record<string, unknown>>) : {};
  for (const [reportId, entry] of Object.entries(rawEntries)) {
    const status = entry?.status;
    if (status !== "sent" && status !== "no_email" && status !== "failed" && status !== "skipped") continue;
    entries[reportId] = {
      status,
      at: typeof entry.at === "string" ? entry.at : new Date(0).toISOString(),
      attempts: typeof entry.attempts === "number" ? entry.attempts : 1,
      ...(typeof entry.note === "string" ? { note: entry.note } : {})
    };
  }
  return {
    startedAt: typeof raw.startedAt === "string" ? raw.startedAt : new Date().toISOString(),
    startedBy: typeof raw.startedBy === "string" ? raw.startedBy : "",
    finishedAt: typeof raw.finishedAt === "string" ? raw.finishedAt : null,
    tickAt: typeof raw.tickAt === "string" ? raw.tickAt : null,
    stopped: raw.stopped === true,
    entries
  };
}

async function readState(prisma: PrismaClient, importId: string): Promise<MailingState | null> {
  const row = await prisma.platform_settings.findUnique({ where: { key: key(importId) }, select: { value_json: true } });
  return parseState(row?.value_json);
}

/** Read-modify-write under a row lock, so the loop and the admin's buttons never overwrite each other. */
async function updateState(prisma: PrismaClient, importId: string, actorId: string | null, change: (state: MailingState | null) => MailingState): Promise<MailingState> {
  return prisma.$transaction(async (tx) => {
    const k = key(importId);
    await tx.platform_settings.upsert({
      where: { key: k },
      create: { id: randomUUID(), key: k, value_json: {} as Prisma.InputJsonValue, updated_by_id: actorId },
      update: {}
    });
    await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${k} FOR UPDATE`;
    const row = await tx.platform_settings.findUnique({ where: { key: k }, select: { value_json: true } });
    const next = change(parseState(row?.value_json));
    await tx.platform_settings.update({ where: { key: k }, data: { value_json: next as unknown as Prisma.InputJsonValue, updated_by_id: actorId } });
    return next;
  });
}

/** The reports an applied import created (supplements included), from its APPLY history. */
async function importReports(prisma: PrismaClient, importId: string) {
  const job = await prisma.financial_imports.findUnique({ where: { id: importId }, select: { id: true, status: true, source_file_name: true } });
  if (!job) return null;
  const history = await prisma.import_history.findFirst({
    where: { import_type: "finance", import_id: importId, action: "APPLY" },
    orderBy: { created_at: "desc" },
    select: { metadata: true }
  });
  const metadata = (history?.metadata ?? null) as { financeReportIds?: unknown } | null;
  const ids = job.status === "CONFIRMED" && Array.isArray(metadata?.financeReportIds) ? metadata.financeReportIds.filter((id): id is string => typeof id === "string") : [];
  return { job, ids };
}

function quarterOf(periodEnd: Date) {
  const quarter = Math.floor(periodEnd.getUTCMonth() / 3) + 1;
  const year = periodEnd.getUTCFullYear();
  return { quarter, year, label: `${quarter} квартал ${year}` };
}

export async function getImportMailing(prisma: PrismaClient, importId: string): Promise<ImportMailingView | null> {
  const found = await importReports(prisma, importId);
  if (!found) return null;
  const [reports, state] = await Promise.all([
    found.ids.length
      ? prisma.financeReport.findMany({ where: { id: { in: found.ids } }, select: { id: true, userId: true, amount: true, status: true, periodEnd: true } })
      : Promise.resolve([]),
    readState(prisma, importId)
  ]);
  const byId = new Map(reports.map((report) => [report.id, report]));
  const userIds = [...new Set(reports.map((report) => report.userId))];
  const users = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }) : [];
  const userById = new Map(users.map((user) => [user.id, user]));
  const ledgers = new Map(await Promise.all(userIds.map(async (userId) => [userId, await readArtistExpenses(prisma, userId)] as const)));

  const rows: ImportMailingRow[] = found.ids.map((reportId) => {
    const report = byId.get(reportId);
    const mail = state?.entries[reportId] ?? null;
    if (!report) {
      return { reportId, userId: "", name: null, email: null, quarterLabel: "—", amount: 0, withheld: 0, payable: 0, reportStatus: "missing", mail };
    }
    const amount = Number(report.amount) || 0;
    const agreed = report.status === "AGREED";
    const ledger = ledgers.get(report.userId);
    const settlement = ledger ? expensesForReport(ledger, { id: report.id, amount, agreed }) : null;
    const user = userById.get(report.userId);
    return {
      reportId,
      userId: report.userId,
      name: user?.name ?? null,
      email: user?.email ?? null,
      quarterLabel: quarterOf(report.periodEnd).label,
      amount,
      withheld: settlement?.writtenOff ?? 0,
      payable: settlement ? settlement.payable : amount,
      reportStatus: agreed ? "agreed" : "ready",
      mail
    };
  });
  rows.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "ru"));

  const count = (status: ImportMailStatus) => rows.filter((row) => row.mail?.status === status).length;
  const waiting = rows.filter((row) => !row.mail || (row.mail.status === "failed" && row.mail.attempts < MAX_ATTEMPTS && !state?.finishedAt)).length;
  const active = Boolean(state && !state.finishedAt && !state.stopped);
  return {
    importId,
    fileName: found.job.source_file_name,
    importStatus: found.job.status,
    rows,
    totals: {
      reports: rows.length,
      amount: round(rows.reduce((sum, row) => sum + row.amount, 0)),
      withheld: round(rows.reduce((sum, row) => sum + row.withheld, 0)),
      payable: round(rows.reduce((sum, row) => sum + row.payable, 0)),
      sent: count("sent"),
      noEmail: count("no_email"),
      failed: count("failed"),
      skipped: count("skipped"),
      waiting: active ? waiting : rows.filter((row) => !row.mail).length
    },
    running: active,
    startedAt: state?.startedAt ?? null,
    finishedAt: state?.finishedAt ?? null,
    stopped: state?.stopped ?? false,
    etaAt: active && waiting > 0 ? new Date(Date.now() + waiting * MAIL_PACE_MS).toISOString() : null
  };
}

/**
 * Starts (or resumes) the mailing. Reports already mailed are never mailed again; with `retryFailed`
 * the failed ones are tried once more.
 */
export async function startImportMailing(prisma: PrismaClient, params: { importId: string; adminId: string; retryFailed?: boolean }): Promise<void> {
  const found = await importReports(prisma, params.importId);
  if (!found) throw new ImportMailingError("Загрузка не найдена.");
  if (found.job.status !== "CONFIRMED") throw new ImportMailingError("Разослать можно только применённую загрузку.");
  if (found.ids.length === 0) throw new ImportMailingError("В этой загрузке нет отчётов артистам.");
  await updateState(prisma, params.importId, params.adminId, (state) => {
    const entries = { ...(state?.entries ?? {}) };
    if (params.retryFailed) {
      for (const [reportId, entry] of Object.entries(entries)) if (entry.status === "failed") delete entries[reportId];
    }
    return {
      startedAt: state?.startedAt ?? new Date().toISOString(),
      startedBy: state?.startedBy || params.adminId,
      finishedAt: null,
      tickAt: new Date().toISOString(),
      stopped: false,
      entries
    };
  });
  launch(prisma, params.importId);
}

export async function stopImportMailing(prisma: PrismaClient, params: { importId: string; adminId: string }): Promise<void> {
  await updateState(prisma, params.importId, params.adminId, (state) => {
    if (!state) throw new ImportMailingError("Рассылка ещё не начиналась.");
    return { ...state, stopped: true };
  });
}

/** A page view picks a mailing back up when the server restarted in the middle of it. */
export async function resumeImportMailingIfStale(prisma: PrismaClient, importId: string): Promise<void> {
  if (running.has(importId)) return;
  const state = await readState(prisma, importId);
  if (!state || state.finishedAt || state.stopped) return;
  const tick = state.tickAt ? new Date(state.tickAt).getTime() : 0;
  if (Date.now() - tick > STALE_TICK_MS) launch(prisma, importId);
}

function launch(prisma: PrismaClient, importId: string) {
  if (running.has(importId)) return;
  running.add(importId);
  void runMailing(prisma, importId)
    .catch((error) => console.error("[finance-import-mailing] stopped by an error", { importId, error }))
    .finally(() => running.delete(importId));
}

async function record(prisma: PrismaClient, importId: string, reportId: string, entry: ImportMailEntry | null, finished = false) {
  return updateState(prisma, importId, null, (state) => {
    const base = state ?? { startedAt: new Date().toISOString(), startedBy: "", finishedAt: null, tickAt: null, stopped: false, entries: {} };
    const entries = { ...base.entries };
    if (entry) entries[reportId] = entry;
    return { ...base, entries, tickAt: new Date().toISOString(), finishedAt: finished ? new Date().toISOString() : base.finishedAt };
  });
}

async function runMailing(prisma: PrismaClient, importId: string) {
  for (;;) {
    const found = await importReports(prisma, importId);
    const state = await readState(prisma, importId);
    if (!found || !state || state.stopped || state.finishedAt) return;
    const nextId = found.ids.find((reportId) => {
      const entry = state.entries[reportId];
      return !entry || (entry.status === "failed" && entry.attempts < MAX_ATTEMPTS);
    });
    if (!nextId) {
      await record(prisma, importId, "", null, true);
      return;
    }
    const previous = state.entries[nextId];
    const attempts = (previous?.attempts ?? 0) + 1;
    const report = await prisma.financeReport.findUnique({ where: { id: nextId }, select: { id: true, userId: true, amount: true, status: true, periodEnd: true } });
    if (!report) {
      await record(prisma, importId, nextId, { status: "skipped", at: new Date().toISOString(), attempts, note: "Отчёт удалён" });
      continue;
    }
    if (report.status === "AGREED") {
      await record(prisma, importId, nextId, { status: "skipped", at: new Date().toISOString(), attempts, note: "Артист уже согласовал отчёт" });
      continue;
    }
    const { quarter, year } = quarterOf(report.periodEnd);
    const outcome = await notifyUserReportReady({ prisma, userId: report.userId, reportId: report.id, amount: Number(report.amount) || 0, quarter, year });
    const status: ImportMailStatus = outcome.email === "sent" ? "sent" : outcome.email === "off" ? "no_email" : "failed";
    await record(prisma, importId, nextId, {
      status,
      at: new Date().toISOString(),
      attempts,
      ...(status === "no_email" ? { note: "Нет почты или письма выключены — уведомление в кабинете и мессенджерах" } : {}),
      ...(status === "failed" ? { note: attempts < MAX_ATTEMPTS ? "Почта не приняла письмо, повторим через 10 минут" : "Почта не приняла письмо" } : {})
    });
    // Only a letter costs a slot of the hourly limit; a refusal usually means the limit is reached.
    if (status === "sent") await sleep(MAIL_PACE_MS);
    else if (status === "failed") await sleep(RETRY_AFTER_FAIL_MS);
  }
}

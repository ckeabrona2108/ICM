import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageUsers } from "@/lib/admin-users-service";
import {
  ArtistExpenseError,
  addArtistExpense,
  carriedExpenses,
  expensesForReport,
  readArtistExpenses,
  removeArtistExpense,
  setWithholdingOverride,
  type ArtistExpenseLedger
} from "@/lib/artist-expenses";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { listUserReports } from "@/lib/report-service";

export const dynamic = "force-dynamic";

/** Our expenses on an artist, withheld from his next agreed report (see artist-expenses.ts). */
async function guard(context: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!canManageUsers(session.user.role)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  const userId = context.params.id?.trim();
  const user = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }) : null;
  if (!user) return { error: NextResponse.json({ error: "User not found" }, { status: 404 }) };
  return { userId: user.id, adminId: session.user.id };
}

/**
 * The ledger plus every report: for the ones not agreed yet, what their agreement would withhold
 * (the whole debt up to the whole reward, unless the admin set his own sum); for agreed ones a label.
 */
async function view(userId: string, ledger?: ArtistExpenseLedger) {
  const [expenses, reports] = await Promise.all([ledger ? Promise.resolve(ledger) : readArtistExpenses(prisma, userId), listUserReports(prisma, userId, { strict: true }).catch(() => [])]);
  const labels: Record<string, string> = {};
  const upcoming = [];
  for (const report of reports) {
    labels[report.id] = report.quarterLabel;
    if (report.lifecycleState === "agreed") continue;
    const settlement = expensesForReport(expenses, { id: report.id, amount: Number(report.amount) || 0, agreed: false });
    upcoming.push({
      reportId: report.id,
      label: report.quarterLabel,
      reward: settlement.reward,
      writtenOff: settlement.writtenOff,
      payable: settlement.payable,
      closing: settlement.closing,
      override: expenses.overrides?.[report.id] ?? null,
      lines: settlement.lines
    });
  }
  return { expenses, carried: carriedExpenses(expenses), upcoming, labels };
}

export async function GET(_request: Request, context: { params: { id: string } }) {
  const access = await guard(context);
  if ("error" in access) return access.error;
  return NextResponse.json(await view(access.userId));
}

/** The admin's own sum to withhold from one report not agreed yet; amount null → back to the whole debt. */
export async function PATCH(request: Request, context: { params: { id: string } }) {
  const access = await guard(context);
  if ("error" in access) return access.error;
  const body = (await request.json().catch(() => null)) as { reportId?: unknown; amount?: unknown } | null;
  const reportId = typeof body?.reportId === "string" ? body.reportId.trim() : "";
  const reports = await listUserReports(prisma, access.userId, { strict: true }).catch(() => []);
  const report = reports.find((item) => item.id === reportId);
  if (!report) return NextResponse.json({ error: "Отчёт не найден." }, { status: 404 });
  if (report.lifecycleState === "agreed") return NextResponse.json({ error: "Отчёт уже согласован — удержание по нему зафиксировано." }, { status: 400 });
  try {
    const ledger = await setWithholdingOverride(prisma, { userId: access.userId, reportId, adminId: access.adminId, amount: body?.amount ?? null });
    return NextResponse.json(await view(access.userId, ledger));
  } catch (error) {
    if (error instanceof ArtistExpenseError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

export async function POST(request: Request, context: { params: { id: string } }) {
  const access = await guard(context);
  if ("error" in access) return access.error;
  const body = (await request.json().catch(() => null)) as { category?: unknown; amount?: unknown; note?: unknown } | null;
  try {
    const expenses = await addArtistExpense(prisma, { userId: access.userId, adminId: access.adminId, category: body?.category, amount: body?.amount, note: body?.note });
    return NextResponse.json(await view(access.userId, expenses));
  } catch (error) {
    if (error instanceof ArtistExpenseError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

export async function DELETE(request: Request, context: { params: { id: string } }) {
  const access = await guard(context);
  if ("error" in access) return access.error;
  const expenseId = new URL(request.url).searchParams.get("expenseId")?.trim() ?? "";
  try {
    const expenses = await removeArtistExpense(prisma, { userId: access.userId, adminId: access.adminId, expenseId });
    return NextResponse.json(await view(access.userId, expenses));
  } catch (error) {
    if (error instanceof ArtistExpenseError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

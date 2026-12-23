import { NextResponse } from "next/server";

import { PartnerPlatformError, readPartnerPlatformSettings } from "@/lib/partner-platform";
import { requirePlatformPartner } from "@/lib/partner-platform-auth";
import {
  addLabelExpense,
  buildPayoutStatement,
  cleanPartyKey,
  markArtistPayout,
  markStatementMailed,
  payoutStatementCsv,
  readPayoutMarks,
  removeLabelExpense,
  setArtistShare,
  setReleaseSplits
} from "@/lib/partner-platform-payouts";
import { drainStatementQueue, hourlyBudget, queuedStatementCount, queueStatements } from "@/lib/partner-platform-mail-queue";
import { mailStatement, statementFileName, statementPdfFor } from "@/lib/partner-platform-statement";
import { notifyExpenseAddedSafe, notifyShareOfferedSafe, notifySplitParticipantsSafe } from "@/lib/partner-platform-split-notify";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** No query: the statement as CSV for the label's accountant. ?reportId&party: one person's PDF. */
export async function GET(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const url = new URL(request.url);
  const reportId = url.searchParams.get("reportId");
  const party = cleanPartyKey(url.searchParams.get("party"));
  if (reportId && party) {
    const role = url.searchParams.get("role") === "participant" ? "participant" : url.searchParams.get("role") === "owner" ? "owner" : undefined;
    const result = await statementPdfFor(prisma, { partner: context.partner, reportId, partyKey: party, role });
    if (!result) return NextResponse.json({ error: "Строка выплаты не найдена." }, { status: 404 });
    return new Response(new Uint8Array(result.pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(statementFileName(result.line))}`, "Cache-Control": "no-store" }
    });
  }
  const statement = await buildPayoutStatement(prisma, { partnerId: context.partner.id, partnerUserId: context.partner.userId });
  return new Response(payoutStatementCsv(statement), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="vyplaty-artistam.csv"`, "Cache-Control": "no-store" }
  });
}

async function sendOne(partner: Parameters<typeof mailStatement>[0]["partner"], userId: string, reportId: string, partyKey: string, role?: "owner" | "participant") {
  const result = await statementPdfFor(prisma, { partner, reportId, partyKey, role });
  if (!result || !result.line.artistEmail) return false;
  const sent = await mailStatement({ partner, line: result.line, pdf: result.pdf, cabinet: Boolean(result.line.artistUserId) });
  if (sent) await markStatementMailed(prisma, { partnerId: partner.id, userId, reportId, partyKey });
  return sent;
}

/**
 * { action: "paid" | "unpaid", reportId, artistUserId } (paid also emails the statement),
 * { action: "share", artistUserId, share }, { action: "splits", releaseId, splits },
 * { action: "expense_add", artistUserId, title, amount, receiptUrl? }, { action: "expense_remove", expenseId },
 * { action: "mail", reportId, artistUserId, role? }, { action: "mail_all", reportId }.
 */
export async function POST(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const limited = enforceRateLimit({ key: `partner-platform:payouts:${context.partner.id}`, limit: 120, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const base = { partnerId: context.partner.id, userId: context.userId };
  try {
    if (body?.action === "paid" || body?.action === "unpaid") {
      await markArtistPayout(prisma, { ...base, reportId: body.reportId, artistUserId: body.artistUserId, paid: body.action === "paid" });
      if (body.action === "paid") {
        const mailed = await sendOne(context.partner, context.userId, String(body.reportId), String(body.artistUserId)).catch((error) => {
          console.error("[partner-platform] statement mail failed", { partnerId: context.partner.id, error });
          return false;
        });
        return NextResponse.json({ ok: true, mailed });
      }
    } else if (body?.action === "share") {
      const before = await readPayoutMarks(prisma, context.partner.id);
      const offer = await setArtistShare(prisma, { ...base, artistUserId: body.artistUserId, share: body.share });
      if (offer && typeof body.artistUserId === "string") {
        const contractShare = (await readPartnerPlatformSettings(prisma, context.partner.id)).liveContract?.terms.artistShare ?? 0;
        await notifyShareOfferedSafe(prisma, {
          partnerId: context.partner.id,
          artistUserId: body.artistUserId,
          share: offer.share,
          current: before.shares[body.artistUserId] ?? contractShare,
          contractShare
        });
      }
      return NextResponse.json({ ok: true, offered: Boolean(offer) });
    } else if (body?.action === "splits") {
      const releaseId = typeof body.releaseId === "string" ? body.releaseId : "";
      const owns = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id::text AS id FROM icecream.release WHERE id::text = $1 AND roles->'partnerPlatform'->>'partnerId' = $2 LIMIT 1`,
        releaseId,
        context.partner.id
      );
      if (!owns.length) return NextResponse.json({ error: "Релиз не найден." }, { status: 404 });
      const { splits, invited } = await setReleaseSplits(prisma, { ...base, releaseId, splits: body.splits });
      const notified = await notifySplitParticipantsSafe(prisma, { partnerId: context.partner.id, releaseId, invited });
      return NextResponse.json({ ok: true, splits, invited: invited.length, notified });
    } else if (body?.action === "expense_add") {
      const expense = await addLabelExpense(prisma, { ...base, artistUserId: body.artistUserId, title: body.title, amount: body.amount, receiptUrl: body.receiptUrl });
      await notifyExpenseAddedSafe(prisma, { partnerId: context.partner.id, artistUserId: expense.artistUserId, title: expense.title, amount: expense.amount, receipt: Boolean(expense.receiptUrl) });
    } else if (body?.action === "expense_remove") {
      await removeLabelExpense(prisma, { ...base, expenseId: body.expenseId });
    } else if (body?.action === "mail") {
      const party = cleanPartyKey(body.artistUserId);
      if (!party || typeof body.reportId !== "string") return NextResponse.json({ error: "Строка выплаты не найдена." }, { status: 400 });
      const role = body.role === "participant" || body.role === "owner" ? body.role : undefined;
      const sent = await sendOne(context.partner, context.userId, body.reportId, party, role);
      if (!sent) return NextResponse.json({ error: "Не удалось отправить: у получателя нет почты или почта сейчас недоступна." }, { status: 400 });
    } else if (body?.action === "mail_all") {
      if (typeof body.reportId !== "string") return NextResponse.json({ error: "Квартал не найден." }, { status: 400 });
      const statement = await buildPayoutStatement(prisma, { partnerId: context.partner.id, partnerUserId: context.partner.userId });
      const quarter = statement.quarters.find((item) => item.reportId === body.reportId);
      if (!quarter) return NextResponse.json({ error: "Квартал не найден." }, { status: 404 });
      // Into the shared queue: our mail service takes only so many letters an hour.
      const letters = quarter.lines
        .filter((line) => !line.mailedAt && line.artistEmail)
        .map((line) => ({ partnerId: context.partner.id, partnerUserId: context.partner.userId, actorId: context.userId, reportId: quarter.reportId, partyKey: line.partyKey, role: line.role }));
      if (!letters.length) return NextResponse.json({ ok: true, sent: 0, left: 0 });
      await queueStatements(prisma, letters);
      const first = await drainStatementQueue(prisma).catch(() => ({ sent: 0 }));
      const left = await queuedStatementCount(prisma, context.partner.id);
      const etaMinutes = left ? Math.max(5, Math.ceil((left / hourlyBudget()) * 60)) : 0;
      return NextResponse.json({ ok: true, sent: first.sent, left, etaMinutes });
    } else {
      return NextResponse.json({ error: "Неизвестное действие." }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[partner-platform] payouts failed", { partnerId: context.partner.id, error });
    return NextResponse.json({ error: "Не удалось сохранить. Попробуйте ещё раз." }, { status: 500 });
  }
}

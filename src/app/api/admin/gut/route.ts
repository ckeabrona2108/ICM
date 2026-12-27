import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { GutError, attachGut, dropGuts, editGutRow, reconcileGutCodes, reserveGuts } from "@/lib/gut/registry";
import { resolveSheetDifference, syncGutSheet } from "@/lib/gut/sheet";
import { prisma } from "@/lib/prisma";
import { isModerationStaff } from "@/lib/staff-role";

export const dynamic = "force-dynamic";

/** Actions of «Реестр GUT»: reserve, edit, attach, drop, sync, resolve. Admins and moderators. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isModerationStaff(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const actor = { id: session.user.id, name: session.user.name || session.user.email || "Админ" };
  try {
    if (body.action === "reserve") {
      const codes = await reserveGuts(prisma, { count: Number(body.count), artist: String(body.artist ?? ""), title: String(body.title ?? ""), note: String(body.note ?? ""), actor });
      return NextResponse.json({ ok: true, codes });
    }
    if (body.action === "edit") {
      await editGutRow(prisma, { number: Number(body.number), values: (body.values ?? {}) as Record<string, unknown>, actor });
      return NextResponse.json({ ok: true });
    }
    if (body.action === "attach") {
      await attachGut(prisma, { number: Number(body.number), trackId: String(body.trackId ?? ""), actor });
      return NextResponse.json({ ok: true });
    }
    if (body.action === "drop") {
      const mode = body.mode === "now" || body.mode === "later" || body.mode === "back" ? body.mode : null;
      if (!mode || !Array.isArray(body.numbers)) throw new GutError("Не выбраны номера.");
      await dropGuts(prisma, { numbers: body.numbers.map(Number), mode, actor });
      return NextResponse.json({ ok: true });
    }
    if (body.action === "sync") {
      await reconcileGutCodes(prisma, { full: true });
      const state = await syncGutSheet(prisma);
      if (state?.error) throw new GutError(state.error);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "resolve") {
      await resolveSheetDifference(prisma, { number: Number(body.number), side: body.side === "sheet" ? "sheet" : "site", actor });
      const state = await syncGutSheet(prisma);
      if (state?.error) throw new GutError(state.error);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Неизвестное действие." }, { status: 400 });
  } catch (error) {
    if (error instanceof GutError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[admin/gut] failed", error);
    return NextResponse.json({ error: "Не получилось. Попробуйте ещё раз." }, { status: 500 });
  }
}

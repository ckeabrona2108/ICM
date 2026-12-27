import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { confirmFinanceRow } from "@/lib/smart-catalog-sync-service";

/** { rowId }: the admin agrees with the release suggested for a doubtful row. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as { rowId?: unknown } | null;
  try {
    const item = await confirmFinanceRow({ importId: id, rowId: String(body?.rowId ?? ""), adminId: session.user.id });
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось подтвердить строку." }, { status: 400 });
  }
}

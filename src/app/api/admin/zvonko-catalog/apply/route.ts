import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { applyZvonkoCatalogIsrcs, type CatalogIsrcFill } from "@/lib/zvonko-catalog";

export const dynamic = "force-dynamic";

/** Writes the ISRC codes confirmed on the catalog page; each one is re-checked against the database. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const payload = (await request.json().catch(() => null)) as { fills?: unknown; sourceFileName?: unknown } | null;
  const fills = Array.isArray(payload?.fills) ? (payload.fills as CatalogIsrcFill[]).slice(0, 5_000) : [];
  if (fills.length === 0) return NextResponse.json({ error: "Нечего дописывать." }, { status: 400 });

  const result = await applyZvonkoCatalogIsrcs({
    prisma,
    adminId: session.user.id,
    fills,
    sourceFileName: typeof payload?.sourceFileName === "string" ? payload.sourceFileName : undefined
  });
  return NextResponse.json({ ok: true, ...result }, { status: 200 });
}

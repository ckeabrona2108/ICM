import type { PrismaClient } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminSession } from "@/lib/admin-api-auth";
import { assertAdminOwner, LegacyAdminError, readAudit, readOwnerEvaluation } from "@/lib/legacy/admin";
import { getOwnerView } from "@/lib/legacy/service";
import { readLedger, readProgress } from "@/lib/legacy/store";
import { OWNER_TYPES } from "@/lib/legacy/types";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const ownerInput = z.object({ ownerType: z.enum(OWNER_TYPES), ownerId: z.string().uuid() });

/** One artist's or partner's Legacy for the admin: progress, unlocks, XP journal, audit. Read only. */
export async function GET(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const parsed = ownerInput.safeParse({ ownerType: url.searchParams.get("type")?.toUpperCase(), ownerId: url.searchParams.get("id") });
  if (!parsed.success) return NextResponse.json({ error: "Неверный тип или ID профиля." }, { status: 400 });
  const db = prisma as unknown as PrismaClient;
  const owner = parsed.data;
  const { ownerType, ownerId } = owner;
  try {
    await assertAdminOwner(db, owner);
    const progress = await readProgress(db, ownerType, ownerId);
    const [view, evaluation, ledger, audit] = await Promise.all([
      getOwnerView(db, owner, { refresh: false }),
      readOwnerEvaluation(db, owner, progress?.metrics ?? null),
      readLedger(db, ownerType, ownerId),
      readAudit(db, owner)
    ]);
    // The admin sees raw metrics for support.
    return NextResponse.json({ owner, view, evaluation, metrics: progress?.metrics ?? null, computedAt: progress?.computedAt ?? null, ledger, audit });
  } catch (error) {
    if (error instanceof LegacyAdminError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[legacy-admin] owner lookup failed", error);
    return NextResponse.json({ error: "Не удалось загрузить профиль Legacy." }, { status: 503 });
  }
}

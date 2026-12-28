import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageUsers } from "@/lib/admin-users-service";
import { authOptions } from "@/lib/auth";
import { CatalogTransferError, fixTransferCodes, listTransfersForAdmin, setTransferStatus, skipTransferRelease } from "@/lib/catalog-transfer";
import type { CatalogTransferRequest } from "@/lib/catalog-transfer-shared";
import { ensureTransferGuts, isGutTableMissing, transferGutRanges } from "@/lib/gut/registry";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

async function admin() {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!canManageUsers(session.user.role)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { adminId: session.user.id };
}

export async function GET() {
  const access = await admin();
  if ("error" in access) return access.error;
  const [requests, guts] = await Promise.all([
    listTransfersForAdmin(prisma),
    transferGutRanges(prisma).catch(() => new Map<string, string>())
  ]);
  return NextResponse.json({ requests: requests.map((item) => ({ ...item, guts: guts.get(item.id) ?? null })) });
}

/** What was asked is already saved; the timer gives the codes later if this fails. */
async function syncGuts(request: CatalogTransferRequest) {
  if (request.status !== "sent" && request.status !== "transferring") return;
  await ensureTransferGuts(prisma, [request]).catch((error) => {
    if (!isGutTableMissing(error)) console.error("[admin-catalog-transfer] codes not given", error);
  });
}

/** { userId, requestId, status, note, seenAt } — move a request on; the artist is told. */
export async function POST(request: Request) {
  const access = await admin();
  if ("error" in access) return access.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    const updated = await setTransferStatus(prisma, {
      userId: String(body?.userId ?? ""),
      requestId: String(body?.requestId ?? ""),
      adminId: access.adminId,
      status: body?.status,
      note: body?.note,
      seenAt: body?.seenAt
    });
    await syncGuts(updated);
    return NextResponse.json({ request: updated });
  } catch (error) {
    if (error instanceof CatalogTransferError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[admin-catalog-transfer] failed", error);
    return NextResponse.json({ error: "Не удалось сменить статус." }, { status: 500 });
  }
}

/** One release of a request: { action: "codes", newUpc, isrcs } | { action: "skip", reason } | { action: "restore" }. */
export async function PATCH(request: Request) {
  const access = await admin();
  if ("error" in access) return access.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const target = { userId: String(body?.userId ?? ""), requestId: String(body?.requestId ?? ""), adminId: access.adminId, upc: String(body?.upc ?? ""), seenAt: body?.seenAt };
  try {
    if (body?.action !== "codes" && body?.action !== "skip" && body?.action !== "restore") return NextResponse.json({ error: "Неизвестное действие." }, { status: 400 });
    const updated =
      body.action === "codes"
        ? await fixTransferCodes(prisma, { ...target, newUpc: body.newUpc, isrcs: body.isrcs })
        : await skipTransferRelease(prisma, { ...target, skip: body.action === "skip", reason: body.reason });
    await syncGuts(updated);
    return NextResponse.json({ request: updated });
  } catch (error) {
    if (error instanceof CatalogTransferError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[admin-catalog-transfer] release edit failed", error);
    return NextResponse.json({ error: "Не удалось сохранить." }, { status: 500 });
  }
}

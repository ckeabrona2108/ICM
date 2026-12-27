import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageUsers } from "@/lib/admin-users-service";
import { authOptions } from "@/lib/auth";
import { CatalogTransferError, listTransfersForAdmin, setTransferStatus } from "@/lib/catalog-transfer";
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
    if (updated.status === "sent" || updated.status === "transferring") {
      // The status is already saved; the timer gives the codes later if this fails.
      await ensureTransferGuts(prisma, [updated]).catch((error) => {
        if (!isGutTableMissing(error)) console.error("[admin-catalog-transfer] codes not given", error);
      });
    }
    return NextResponse.json({ request: updated });
  } catch (error) {
    if (error instanceof CatalogTransferError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[admin-catalog-transfer] failed", error);
    return NextResponse.json({ error: "Не удалось сменить статус." }, { status: 500 });
  }
}

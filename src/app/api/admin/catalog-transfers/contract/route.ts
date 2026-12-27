import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageUsers } from "@/lib/admin-users-service";
import { authOptions } from "@/lib/auth";
import { CatalogTransferError, loadTransferContract } from "@/lib/catalog-transfer";
import { transferContractResponse } from "@/lib/catalog-transfer-contract";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET ?id=<userId>:<requestId>[&view=1] — the transfer contract signed by both sides. Admin only: passport data. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageUsers(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const query = new URL(request.url).searchParams;
  const [userId = "", requestId = ""] = (query.get("id") ?? "").split(":");
  const format = query.get("view") ? "html" : "docx";
  try {
    const found = await loadTransferContract(prisma, { userId, requestId, format, forAdmin: true });
    if (!found) return NextResponse.json({ error: "Артист ещё не подписал договор на перенос." }, { status: 404 });
    return transferContractResponse(found, format);
  } catch (error) {
    if (error instanceof CatalogTransferError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[catalog-transfer] admin contract failed", error);
    return NextResponse.json({ error: "Не удалось собрать договор." }, { status: 500 });
  }
}

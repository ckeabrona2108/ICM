import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageUsers } from "@/lib/admin-users-service";
import { authOptions } from "@/lib/auth";
import { listUserTransfers } from "@/lib/catalog-transfer";
import { buildTransferSheet } from "@/lib/catalog-transfer-sheet";
import { ensureTransferGuts, isGutTableMissing } from "@/lib/gut/registry";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET ?ids=<userId>:<requestId>,… — the transfer sheet for Zvonko, one file for the picked requests. Admin only. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageUsers(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const pairs = (new URL(request.url).searchParams.get("ids") ?? "")
    .split(",")
    .map((item) => item.split(":"))
    .filter((pair) => pair.length === 2 && pair[0] && pair[1])
    .slice(0, 50);
  if (pairs.length === 0) return NextResponse.json({ error: "Не выбраны заявки." }, { status: 400 });
  const picked = [];
  for (const [userId, requestId] of pairs) {
    const found = (await listUserTransfers(prisma, userId)).find((item) => item.id === requestId);
    if (found) picked.push(found);
  }
  if (picked.length === 0) return NextResponse.json({ error: "Заявки не найдены." }, { status: 404 });

  // The file is taken to be sent to Zvonko: every track gets its code now. Without the register the column stays blank.
  const codes = await ensureTransferGuts(prisma, picked).catch((error) => {
    if (!isGutTableMissing(error)) console.error("[admin-catalog-transfer] codes unavailable", error);
    return undefined;
  });

  const artist = picked.length === 1 ? (picked[0].releases[0]?.artist ?? "artist") : `${picked.length}-zayavki`;
  const safe = artist.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40) || "perenos";
  const date = new Date().toISOString().slice(0, 10);
  const filename = `Перенос каталога ${safe} ${date}.xlsx`;
  return new NextResponse(new Uint8Array(buildTransferSheet(picked, codes)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="perenos-${date}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store"
    }
  });
}

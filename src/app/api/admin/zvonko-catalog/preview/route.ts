import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { guessTransfers, openTransfersByUpc } from "@/lib/catalog-transfer";
import { prisma } from "@/lib/prisma";
import { previewZvonkoCatalog } from "@/lib/zvonko-catalog";

export const dynamic = "force-dynamic";

/** Reads Zvonko's catalog export and compares it with our releases. Writes nothing. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Прикрепите файл выгрузки каталога." }, { status: 400 });
    }
    const report = await previewZvonkoCatalog({ prisma, buffer: await file.arrayBuffer() });
    const transfers = await openTransfersByUpc(prisma).catch(() => new Map());
    for (const row of report.notInOurs) row.transfer = transfers.get(row.upc.replace(/^0+/u, "")) ?? null;
    const guesses = await guessTransfers(prisma, {
      upcs: report.fileUpcs,
      unknown: report.notInOurs.filter((row) => !row.transfer).map((row) => ({ upc: row.upc, title: row.title, artist: row.artist, isrcs: row.isrcs }))
    }).catch((error) => {
      console.error("[zvonko-catalog] transfer guesses failed", error);
      return [];
    });
    return NextResponse.json({ ok: true, fileName: file.name, report: { ...report, fileUpcs: [] }, guesses }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось прочитать файл.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

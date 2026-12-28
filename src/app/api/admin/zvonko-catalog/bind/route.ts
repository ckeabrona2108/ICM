import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { markTransferredReleases } from "@/lib/catalog-transfer";
import { prisma } from "@/lib/prisma";
import { bindZvonkoCatalogReleases } from "@/lib/zvonko-catalog-binding";

export const dynamic = "force-dynamic";

/** Binds releases from Zvonko's catalog export to an artist's account (no delivery, no payment). */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const userId = String(formData.get("userId") ?? "").trim();
    let upcs: unknown = [];
    try {
      upcs = JSON.parse(String(formData.get("upcs") ?? "[]"));
    } catch {
      upcs = [];
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Прикрепите файл выгрузки каталога." }, { status: 400 });
    }
    if (!userId) return NextResponse.json({ error: "Выберите артиста." }, { status: 400 });
    if (!Array.isArray(upcs)) return NextResponse.json({ error: "Неверный список релизов." }, { status: 400 });

    const result = await bindZvonkoCatalogReleases({
      prisma,
      adminId: session.user.id,
      userId,
      buffer: await file.arrayBuffer(),
      upcs: upcs.map(String),
      sourceFileName: file.name
    });
    const complete = await markTransferredReleases(prisma, {
      userId,
      adminId: session.user.id,
      bound: result.created.map((item) => ({ upc: item.upc, releaseId: item.releaseId }))
    }).catch((error) => {
      console.error("[zvonko-catalog] transfer marking failed", error);
      return [];
    });
    return NextResponse.json({ ok: true, ...result, transfersComplete: complete.length }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось привязать релизы.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { buildArtistTemplate, readSheetRows } from "@/lib/catalog-transfer-sheet";
import { rowsToTransferReleases } from "@/lib/catalog-transfer-shared";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const MAX_BYTES = 5 * 1024 * 1024;

/** GET — the blank table to fill in Excel. */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return new NextResponse(new Uint8Array(buildArtistTemplate()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="perenos-relizov.xlsx"; filename*=UTF-8''${encodeURIComponent("Перенос релизов.xlsx")}`,
      "Cache-Control": "no-store"
    }
  });
}

/** An xlsx/csv catalog export → releases for the transfer form (nothing is saved). */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceRateLimit({ key: `catalog-transfer:parse:${session.user.id}`, limit: 30, windowMs: 60 * 60_000 });
  if (limited) return limited;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Прикрепите файл." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Файл больше 5 МБ." }, { status: 400 });
  if (!/\.(xlsx|xls|csv)$/iu.test(file.name)) return NextResponse.json({ error: "Нужен файл Excel (.xlsx, .xls) или .csv." }, { status: 400 });
  try {
    const { releases, artistLinks, skipped, warnings } = rowsToTransferReleases(readSheetRows(await file.arrayBuffer()));
    if (releases.length === 0) return NextResponse.json({ error: "В файле нет строк, где заполнены и UPC, и ISRC." }, { status: 400 });
    return NextResponse.json({ releases, artistLinks, skipped, warnings });
  } catch {
    return NextResponse.json({ error: "Не удалось прочитать файл." }, { status: 400 });
  }
}

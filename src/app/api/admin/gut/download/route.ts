import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { GUT_STATUS_LABEL } from "@/lib/gut/codes";
import { listGutCodes } from "@/lib/gut/registry";
import { prisma } from "@/lib/prisma";
import { isModerationStaff } from "@/lib/staff-role";
import { writeXlsx, type XlsxCell } from "@/lib/xlsx-writer";

export const dynamic = "force-dynamic";

const COLUMNS: Array<[string, number]> = [["GUT", 13], ["Исполнитель", 34], ["Название релиза", 38], ["Трек", 38], ["ISRC", 16], ["UPC", 17], ["Статус", 20], ["Проверить", 44]];

/** The whole register as an Excel file. Admins and moderators. */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isModerationStaff(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const rows = (await listGutCodes(prisma)).reverse();
  const text = (value: string | null): XlsxCell => ({ value, style: "text" });
  const file = writeXlsx([
    {
      name: "Реестр GUT",
      widths: COLUMNS.map(([, width]) => width),
      frozenRows: 1,
      filterRow: 1,
      rows: [
        COLUMNS.map(([title]): XlsxCell => ({ value: title, style: "header" })),
        ...rows.map((row): XlsxCell[] => [{ value: row.code, style: "bold" }, text(row.artist), text(row.releaseTitle), text(row.trackTitle), text(row.isrc), text(row.upc), text(GUT_STATUS_LABEL[row.status]), text(row.issue)])
      ]
    }
  ]);
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="gut-${date}.xlsx"; filename*=UTF-8''${encodeURIComponent(`Реестр GUT ${date}.xlsx`)}`,
      "Cache-Control": "no-store"
    }
  });
}

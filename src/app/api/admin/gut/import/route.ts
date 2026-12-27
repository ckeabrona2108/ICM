import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import * as XLSX from "xlsx";

import { authOptions } from "@/lib/auth";
import { GutError, importLegacyGuts, reconcileGutCodes } from "@/lib/gut/registry";
import { prisma } from "@/lib/prisma";
import { isModerationStaff } from "@/lib/staff-role";

export const dynamic = "force-dynamic";

const MAX_BYTES = 5 * 1024 * 1024;

/** The old GUT sheet as a file (xlsx or csv). Without `apply` only tells what will happen. Admins and moderators. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isModerationStaff(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Прикрепите файл таблицы." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Файл больше 5 МБ, это не та таблица." }, { status: 400 });
  const apply = form?.get("apply") === "1";
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    let matrix: unknown[][];
    try {
      // A csv is UTF-8 text; read as bytes it would be taken for a Windows encoding.
      const book = /\.csv$/iu.test(file.name) ? XLSX.read(buffer.toString("utf8"), { type: "string", raw: true }) : XLSX.read(buffer, { type: "buffer", raw: true });
      matrix = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]!]!, { header: 1, raw: false, defval: "" }) as unknown[][];
    } catch {
      throw new GutError("Файл не читается. Скачайте таблицу из Google как .xlsx или .csv.");
    }
    const report = await importLegacyGuts(prisma, { matrix, apply, actor: { id: session.user.id, name: session.user.name || session.user.email || "Админ" } });
    // From here on codes are given out: the releases already waiting get theirs at once.
    if (apply) await reconcileGutCodes(prisma, { full: true });
    return NextResponse.json({ ok: true, applied: apply, report });
  } catch (error) {
    if (error instanceof GutError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[admin/gut/import] failed", error);
    return NextResponse.json({ error: "Не удалось загрузить таблицу." }, { status: 500 });
  }
}

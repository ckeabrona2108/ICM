import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageUsers } from "@/lib/admin-users-service";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { artistReportPdfFor } from "@/lib/report-statement-pdf-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The act of an artist's report exactly as he gets it: unsigned by him until he agrees it, then
 * with his signature from the contract and the time he agreed.
 */
export async function GET(request: Request, { params }: { params: { id: string; reportId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageUsers(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const file = await artistReportPdfFor(prisma, params.id, params.reportId);
  if (!file) return new NextResponse("По этому отчёту акта нет: в нём нет строк (ручное начисление или перенос баланса).", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new NextResponse(new Uint8Array(file.content), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="act.pdf"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      "Cache-Control": "private, no-store"
    }
  });
}

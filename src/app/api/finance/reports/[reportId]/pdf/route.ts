import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { artistReportPdfFor } from "@/lib/report-statement-pdf-server";

export const runtime = "nodejs";

/** The quarter report as a PDF: the artist's own report only, net amounts, nothing internal. */
export async function GET(request: Request, { params }: { params: { reportId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const file = await artistReportPdfFor(prisma, session.user.id, params.reportId);
  if (!file) return NextResponse.json({ error: "Отчёт не найден." }, { status: 404 });
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new NextResponse(new Uint8Array(file.content), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="report.pdf"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      "Cache-Control": "private, no-store"
    }
  });
}

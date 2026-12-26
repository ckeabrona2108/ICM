import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { documentLogo } from "@/lib/document-logo";
import { prisma } from "@/lib/prisma";
import { reportDetailsWorkbook } from "@/lib/report-details-xlsx";
import { listUserReports } from "@/lib/report-service";

export const runtime = "nodejs";

/** The artist's own details as Excel: one quarter with ?report=, all of them without it. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const reportId = new URL(request.url).searchParams.get("report");
  const reports = await listUserReports(prisma, session.user.id, { strict: true });
  const file = reportDetailsWorkbook(reportId ? reports.filter((report) => report.id === reportId) : reports, await documentLogo());
  if (!file) return NextResponse.json({ error: "Детализации нет." }, { status: 404 });
  return new NextResponse(new Uint8Array(file.content), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="details.xlsx"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

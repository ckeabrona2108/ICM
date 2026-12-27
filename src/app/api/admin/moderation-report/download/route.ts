import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { z } from "zod";

import { authOptions } from "@/lib/auth";
import { loadModerationReport } from "@/lib/moderation-report";
import { buildModerationReportXlsx } from "@/lib/moderation-report-xlsx";
import { prisma } from "@/lib/prisma";
import { isModerationStaff } from "@/lib/staff-role";

export const dynamic = "force-dynamic";

const schema = z.object({
  year: z.coerce.number().int().min(2020).max(2100),
  month: z.coerce.number().int().min(1).max(12).optional(),
  moderator: z.string().uuid().optional()
});

/** The report as an Excel file: a month, or the whole year without `month`. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isModerationStaff(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Неверный период." }, { status: 400 });

  const isAdmin = session.user.role === "ADMIN";
  const { year, month = null } = parsed.data;
  // A moderator gets only their own releases, whatever the address says.
  const person = isAdmin ? parsed.data.moderator ?? null : session.user.id;
  const report = await loadModerationReport(prisma, { moderatorId: person, year, withPeople: isAdmin });
  if (!report?.months.some((item) => month === null || item.month === month)) {
    return NextResponse.json({ error: "За этот период релизов нет." }, { status: 404 });
  }
  const owner = !person
    ? "все модераторы"
    : report.people.find((item) => item.id === person)?.name ?? report.months[0]!.rows[0]!.moderator;
  const period = month === null ? String(year) : `${year}-${String(month).padStart(2, "0")}`;
  const file = buildModerationReportXlsx({ months: report.months, year, month, owner, withModerator: !person });
  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="otchet-${period}.xlsx"; filename*=UTF-8''${encodeURIComponent(`Отчёт ${period}, ${owner}.xlsx`)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

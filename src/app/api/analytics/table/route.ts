import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { getAnalyticsTable } from "@/lib/analytics-table";
import { sanitizeBreakdowns, type AnalyticsTableContent } from "@/lib/analytics-table-columns";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;

/** Rows of the table under the analytics, split by the columns the artist switched on. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const query = new URL(request.url).searchParams;
  const by = query.get("by");
  const content: AnalyticsTableContent = by === "track" || by === "total" ? by : "release";
  const releaseId = query.get("release_id")?.trim();
  if (releaseId && !UUID.test(releaseId)) return NextResponse.json({ error: "Релиз не найден" }, { status: 400 });
  const days = Number(query.get("days") ?? "30");

  try {
    const payload = await getAnalyticsTable(prisma, {
      user_id: session.user.id,
      content,
      breakdowns: sanitizeBreakdowns(content, (query.get("cols") ?? "").split(","), { platform: false, country: false }),
      release_id: releaseId || undefined,
      platform: query.get("platform") ?? undefined,
      upc: query.get("upc") ?? undefined,
      country: query.get("country") ?? undefined,
      days: Number.isFinite(days) ? days : 30
    });
    return NextResponse.json(payload);
  } catch (error) {
    console.error("[analytics/table] failed", error);
    return NextResponse.json({ error: "Не удалось загрузить таблицу" }, { status: 500 });
  }
}

import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import type { AnalyticsAudienceApiResponse } from "@/lib/api/contracts";
import { getAnalyticsAudience } from "@/lib/analytics-query-service";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Streams per track and the listener breakdown (age, gender, device, OS) for the analytics page. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const daysRaw = Number(url.searchParams.get("days") ?? "30");
  const result = await getAnalyticsAudience(prisma, {
    user_id: session.user.id,
    release_id: url.searchParams.get("release_id")?.trim() || undefined,
    platform: url.searchParams.get("platform")?.trim() || undefined,
    days: Number.isFinite(daysRaw) ? daysRaw : 30
  });

  const payload: AnalyticsAudienceApiResponse = {
    latest_report_date: result.latestReportDate,
    tracks: result.tracks,
    audience: result.audience
  };
  return NextResponse.json(payload, { status: 200 });
}

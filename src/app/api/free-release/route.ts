import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getFreeReleaseStatus } from "@/lib/free-release";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // The wizard passes the release being sent, so re-sending that release itself is never "another" one.
  const forReleaseId = new URL(request.url).searchParams.get("releaseId")?.trim() || undefined;
  const { state, reason, steps, releaseId, movableFrom } = await getFreeReleaseStatus(prisma, session.user.id, { forReleaseId });
  return NextResponse.json({ state, reason, steps, releaseId, movableFrom: movableFrom ?? null }, { headers: { "cache-control": "no-store" } });
}

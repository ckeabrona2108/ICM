import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageReleasesSession } from "@/lib/admin-release-service";
import { authOptions } from "@/lib/auth";
import { getReleaseLyricsReports, runAdminTrackLyricsCheck } from "@/lib/lyrics-check-service";
import { prisma } from "@/lib/prisma";

async function authorize() {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!(await canManageReleasesSession({ prisma, userId: session.user.id, role: session.user.role }))) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { session };
}

/** AI lyrics reports for every track of the release (the artist's or a moderator's check). */
export async function GET(_request: Request, context: { params: { id: string } }) {
  const auth = await authorize();
  if (auth.error) return auth.error;
  const releaseId = context.params.id?.trim();
  if (!releaseId) return NextResponse.json({ error: "Release id is required" }, { status: 400 });
  return NextResponse.json({ tracks: await getReleaseLyricsReports(prisma, releaseId) });
}

/** The moderator runs the check for one track; no monthly limit. */
export async function POST(request: Request, context: { params: { id: string } }) {
  const auth = await authorize();
  if (auth.error) return auth.error;
  const releaseId = context.params.id?.trim();
  const payload = (await request.json().catch(() => null)) as { trackId?: unknown } | null;
  const trackId = typeof payload?.trackId === "string" ? payload.trackId : "";
  if (!releaseId || !trackId) return NextResponse.json({ error: "Track id is required" }, { status: 400 });
  const report = await runAdminTrackLyricsCheck(prisma, { adminId: auth.session.user.id, releaseId, trackId });
  if (!report) return NextResponse.json({ error: "У трека нет текста." }, { status: 404 });
  return NextResponse.json({ tracks: await getReleaseLyricsReports(prisma, releaseId) });
}

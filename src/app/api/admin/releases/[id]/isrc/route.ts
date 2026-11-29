import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { createAdminLog } from "@/lib/admin-log-service";
import { canManageReleasesSession } from "@/lib/admin-release-service";
import { prisma } from "@/lib/prisma";
import { checkReleaseTrackIsrcs, normalizeIsrc, saveReleaseTrackIsrcs } from "@/lib/track-isrc";

/** The release's tracks with their ISRC, for the approve window on the releases list. */
export async function GET(_request: Request, context: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await canManageReleasesSession({ prisma, userId: session.user.id, role: session.user.role }))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const releaseId = context.params.id?.trim();
  if (!releaseId) return NextResponse.json({ error: "Release id is required" }, { status: 400 });
  const tracks = await prisma.track.findMany({
    where: { releaseId },
    select: { id: true, title: true, subtitle: true, isrc: true },
    orderBy: { index: "asc" }
  });
  return NextResponse.json({
    tracks: tracks.map((track) => ({
      id: track.id,
      title: track.title,
      subtitle: track.subtitle ?? undefined,
      isrc: track.isrc ?? ""
    }))
  });
}

/** Sets the ISRC of a release's tracks after approval; an emptied field clears the code. */
export async function PUT(request: Request, context: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await canManageReleasesSession({ prisma, userId: session.user.id, role: session.user.role }))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const releaseId = context.params.id?.trim();
  if (!releaseId) return NextResponse.json({ error: "Release id is required" }, { status: 400 });

  const payload = (await request.json().catch(() => null)) as { isrcs?: unknown } | null;
  const input = payload?.isrcs && typeof payload.isrcs === "object" ? (payload.isrcs as Record<string, unknown>) : {};
  const checked = await checkReleaseTrackIsrcs({ prisma, releaseId, input });
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });

  const before = await prisma.track.findMany({ where: { releaseId }, select: { id: true, isrc: true } });
  const cleared = before
    .filter((track) => track.id in input && !normalizeIsrc(input[track.id]) && normalizeIsrc(track.isrc))
    .map((track) => track.id);
  const changed = await saveReleaseTrackIsrcs({ prisma, releaseId, entries: checked.entries });
  if (cleared.length > 0) {
    await prisma.track.updateMany({ where: { id: { in: cleared }, releaseId }, data: { isrc: null } });
  }
  if (changed + cleared.length > 0) {
    await createAdminLog(prisma, {
      adminId: session.user.id,
      action: "release_isrc_update",
      targetType: "release",
      targetId: releaseId,
      oldValue: Object.fromEntries(before.map((track) => [track.id, track.isrc])),
      newValue: { ...Object.fromEntries(checked.entries.map((entry) => [entry.trackId, entry.isrc])), ...Object.fromEntries(cleared.map((id) => [id, null])) }
    });
  }

  return NextResponse.json({
    ok: true,
    changed: changed + cleared.length,
    isrcs: Object.fromEntries(checked.entries.map((entry) => [entry.trackId, entry.isrc]))
  });
}

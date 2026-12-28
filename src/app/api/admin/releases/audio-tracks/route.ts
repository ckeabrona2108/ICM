import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageReleasesSession } from "@/lib/admin-release-service";
import type { AudioTargetTrack } from "@/lib/audio-file-match";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** { releaseIds } → their tracks, for laying files out over them. Reads only. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await canManageReleasesSession({ prisma, userId: session.user.id, role: session.user.role }))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { releaseIds?: unknown } | null;
  const ids = (Array.isArray(body?.releaseIds) ? body.releaseIds : []).filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/iu.test(id)).slice(0, 300);
  if (ids.length === 0) return NextResponse.json({ error: "Не выбраны релизы." }, { status: 400 });
  const releases = await prisma.release.findMany({
    where: { id: { in: ids } },
    select: { id: true, title: true, performer: true, upc: true, track: { orderBy: { index: "asc" }, select: { id: true, index: true, title: true, subtitle: true, isrc: true, track: true } } }
  });
  const order = new Map(ids.map((id, index) => [id, index]));
  const tracks = releases
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    .flatMap((release) =>
      release.track.map((track): AudioTargetTrack => ({
        id: track.id,
        releaseId: release.id,
        releaseTitle: release.title,
        artist: release.performer ?? "",
        upc: release.upc,
        index: track.index,
        title: track.title,
        subtitle: track.subtitle,
        isrc: track.isrc,
        hasAudio: Boolean(track.track?.trim())
      }))
    );
  return NextResponse.json({ tracks });
}

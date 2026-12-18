import { NextResponse } from "next/server";
import { z } from "zod";

import { requireLegacyOwner } from "@/lib/legacy/api-auth";
import { recordSnippetMade } from "@/lib/legacy/service";
import { syncOwner } from "@/lib/legacy/sync";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const body = z.object({ releaseId: z.string().uuid().nullable(), clipStart: z.number().min(0).max(36000) });

/** Snippet Studio finished a video: counts toward «Сниппетмейкер» and «Видеофабрика». */
export async function POST(request: Request) {
  const auth = await requireLegacyOwner("ARTIST");
  if ("error" in auth) return auth.error;
  const limited = enforceRateLimit({ key: "legacy-snippet:" + auth.owner.ownerId, limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 });
  try {
    const { releaseId, clipStart } = parsed.data;
    // Only the artist's own release counts; a file from the computer counts once per fragment.
    if (releaseId && !await prisma.release.findFirst({ where: { id: releaseId, userId: auth.owner.ownerId }, select: { id: true } })) {
      return NextResponse.json({ ok: false }, { status: 404 });
    }
    const fresh = await recordSnippetMade(auth.db, auth.owner.ownerId, releaseId, clipStart);
    if (fresh) await syncOwner(auth.db, "ARTIST", auth.owner.ownerId, { source: "event" });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[legacy] snippet event failed", error);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}

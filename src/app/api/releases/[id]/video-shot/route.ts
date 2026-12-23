import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { replaceRejectedVideoShot } from "@/lib/video-shot-review";

export const dynamic = "force-dynamic";

/** The artist replaces a rejected video shot: { trackId, file: { storageKey, url, fileName, contentType, sizeBytes } }. */
export async function POST(request: Request, context: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const payload = (await request.json().catch(() => null)) as { trackId?: unknown; file?: unknown } | null;
  const trackId = typeof payload?.trackId === "string" ? payload.trackId.trim() : "";
  const file = payload?.file && typeof payload.file === "object" ? (payload.file as Record<string, unknown>) : null;
  const storageKey = typeof file?.storageKey === "string" ? file.storageKey : "";
  if (!trackId || !storageKey) return NextResponse.json({ error: "Некорректный запрос." }, { status: 400 });
  const result = await replaceRejectedVideoShot({
    prisma,
    userId: session.user.id,
    releaseId: context.params.id,
    trackId,
    file: {
      storageKey,
      url: typeof file?.url === "string" ? file.url : undefined,
      fileName: typeof file?.fileName === "string" ? file.fileName : undefined,
      contentType: typeof file?.contentType === "string" ? file.contentType : undefined,
      sizeBytes: typeof file?.sizeBytes === "number" ? file.sizeBytes : undefined
    }
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}

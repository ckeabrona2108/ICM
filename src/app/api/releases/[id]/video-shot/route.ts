import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { addVideoShot, quoteVideoShot } from "@/lib/video-shot-add";
import { readVideoShotUpload } from "@/lib/video-shot-attach";
import { replaceRejectedVideoShot } from "@/lib/video-shot-review";

export const dynamic = "force-dynamic";

function getAppBaseUrl(request: Request): string {
  const configured = process.env.NEXTAUTH_URL?.trim() || process.env.NEXT_PUBLIC_DOMAIN?.trim();
  if (configured) return configured.replace(/\/+$/u, "");
  return new URL(request.url).origin;
}

/** What adding a video shot to ?trackId= costs now: { amountRub } (0 when included). */
export async function GET(request: Request, context: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const trackId = new URL(request.url).searchParams.get("trackId")?.trim() ?? "";
  if (!trackId) return NextResponse.json({ error: "Некорректный запрос." }, { status: 400 });
  const quote = await quoteVideoShot({ prisma, userId: session.user.id, releaseId: context.params.id, trackId });
  if (!quote.ok) return NextResponse.json({ error: quote.error }, { status: quote.status });
  return NextResponse.json({ ok: true, amountRub: quote.amountRub });
}

/**
 * { trackId, file: { storageKey, url, fileName, contentType, sizeBytes }, add?: true }
 * `add`: a new video shot on a released track (may answer with a payment link).
 * Without it: a new file instead of a rejected one, already paid.
 */
export async function POST(request: Request, context: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const payload = (await request.json().catch(() => null)) as { trackId?: unknown; file?: unknown; add?: unknown } | null;
  const trackId = typeof payload?.trackId === "string" ? payload.trackId.trim() : "";
  const file = readVideoShotUpload(payload?.file);
  if (!trackId || !file) return NextResponse.json({ error: "Некорректный запрос." }, { status: 400 });
  const releaseId = context.params.id;

  if (payload?.add === true) {
    const limited = enforceRateLimit({ key: `video-shot:add:${session.user.id}`, limit: 20, windowMs: 10 * 60_000 });
    if (limited) return limited;
    const baseUrl = getAppBaseUrl(request);
    const added = await addVideoShot({
      prisma,
      userId: session.user.id,
      email: session.user.email ?? null,
      releaseId,
      trackId,
      file,
      returnUrlFor: (orderId) => `${baseUrl}/dashboard/releases/${releaseId}?video_shot=1&pay_order=${orderId}`
    });
    if (!added.ok) return NextResponse.json({ error: added.error }, { status: added.status });
    return NextResponse.json(added.kind === "payment" ? { ok: true, confirmationUrl: added.confirmationUrl } : { ok: true });
  }

  const result = await replaceRejectedVideoShot({ prisma, userId: session.user.id, releaseId, trackId, file });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}

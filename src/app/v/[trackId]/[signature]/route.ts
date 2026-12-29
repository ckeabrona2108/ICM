import { NextResponse } from "next/server";

import { getAdminReleaseDownloadTarget } from "@/lib/admin-release-details";
import { prisma } from "@/lib/prisma";
import { createPresignedDownload } from "@/lib/s3";
import { isVideoShotLinkValid } from "@/lib/video-shot-link";
import { readTrackVideoShotFile } from "@/lib/video-shot-shared";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

/** The video shot from the letter to Yandex. No sign-in: the signature in the address is the key. */
export async function GET(request: Request, context: { params: { trackId: string; signature: string } }) {
  const notFound = () => new NextResponse("Видео не найдено или уже заменено", { status: 404, headers: HEADERS });

  const { trackId, signature } = context.params;
  if (!UUID.test(trackId)) return notFound();
  const track = await prisma.track.findUnique({
    where: { id: trackId },
    select: { releaseId: true, video_shot: true, video: true }
  });
  const file = track ? readTrackVideoShotFile(track) : null;
  if (!track?.releaseId || !file || !isVideoShotLinkValid({ trackId, file, signature })) return notFound();

  const target = await getAdminReleaseDownloadTarget({ releaseId: track.releaseId, fileId: `track-${trackId}-video_shot` });
  if (target?.storageKey) {
    const signed = await createPresignedDownload({ key: target.storageKey, expiresIn: 3600 });
    return NextResponse.redirect(new URL(signed.url, request.url), { status: 302, headers: HEADERS });
  }
  if (target?.url) return NextResponse.redirect(new URL(target.url, request.url), { status: 302, headers: HEADERS });
  return notFound();
}

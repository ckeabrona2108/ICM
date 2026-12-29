import { createHmac, timingSafeEqual } from "node:crypto";

import { absoluteSiteUrl } from "@/lib/site-metadata";

/**
 * The public link to one video shot that goes into the letter to Yandex: opened without signing in.
 * It is signed for the exact file, so it can't be guessed and stops working once the artist replaces
 * the video. No table: the signature is recomputed from the track's current file.
 */
function signVideoShot(trackId: string, file: string, secret: string): string {
  return createHmac("sha256", secret).update(`video-shot-link:${trackId}:${file}`).digest("base64url").slice(0, 22);
}

function linkSecret(): string {
  return process.env.NEXTAUTH_SECRET?.trim() ?? "";
}

export function buildVideoShotPublicUrl(trackId: string, file: string, secret: string = linkSecret()): string | null {
  if (!secret) return null;
  return absoluteSiteUrl(`/v/${encodeURIComponent(trackId)}/${signVideoShot(trackId, file, secret)}`);
}

export function isVideoShotLinkValid(
  params: { trackId: string; file: string; signature: string },
  secret: string = linkSecret()
): boolean {
  if (!secret) return false;
  const expected = Buffer.from(signVideoShot(params.trackId, params.file, secret));
  const actual = Buffer.from(params.signature);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

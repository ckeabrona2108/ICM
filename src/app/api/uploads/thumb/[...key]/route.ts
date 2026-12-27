import { NextResponse } from "next/server";

import { isCoverThumbKey, parseCoverThumbWidth } from "@/lib/cover-thumb-url";
import { getCoverThumbnail, type CoverSource } from "@/lib/cover-thumbnail";
import { resolveExistingImageStorageKeyWithFallback, resolvePublicStorageUrlFromKey, streamStoredObject } from "@/lib/s3";
import { authorizeStorageReadRequest } from "@/lib/storage-route-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Older covers sit in a bucket of their own and are reachable only by their public storage address. */
async function loadPublicCover(key: string): Promise<CoverSource | null> {
  const url =
    resolvePublicStorageUrlFromKey(key) ?? `https://s3.icecreammusic.net/${key.split("/").map(encodeURIComponent).join("/")}`;
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return null;
  }
  return { body: response.body, contentLength: Number(response.headers.get("content-length")) || null };
}

async function loadCover(key: string): Promise<CoverSource | null> {
  const stored = (await streamStoredObject({ key })) ?? (await loadPublicCover(key));
  if (stored) return stored;
  // The saved name can differ from the file by letter case or extension.
  const found = await resolveExistingImageStorageKeyWithFallback(key);
  if (!found || found === key || !isCoverThumbKey(found)) return null;
  return (await streamStoredObject({ key: found })) ?? loadPublicCover(found);
}

/** Small copy of a public release cover for lists. Anything unusual goes to the original file. */
export async function GET(request: Request, context: { params: { key?: string[] } }) {
  const access = authorizeStorageReadRequest(context.params.key, null);
  if (!access.allowed) return access.response;
  const width = parseCoverThumbWidth(new URL(request.url).searchParams.get("w"));
  if (!width || !isCoverThumbKey(access.key)) {
    return NextResponse.json({ error: "Unsupported thumbnail" }, { status: 400 });
  }

  try {
    const image = await getCoverThumbnail({
      key: access.key,
      width,
      load: loadCover
    });
    if (image) {
      return new NextResponse(new Uint8Array(image), {
        headers: {
          "Cache-Control": "public, max-age=604800, stale-while-revalidate=2592000",
          "Content-Length": String(image.byteLength),
          "Content-Type": "image/webp"
        }
      });
    }
  } catch (error) {
    console.warn("[cover-thumb]", access.key, error instanceof Error ? error.message : String(error));
  }

  // A relative address keeps the visitor's own host (label sites run on other domains).
  return new NextResponse(null, {
    status: 302,
    headers: {
      Location: `/api/uploads/object/${access.segments.map(encodeURIComponent).join("/")}`,
      "Cache-Control": "no-store"
    }
  });
}

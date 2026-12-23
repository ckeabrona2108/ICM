import { getPlatformMedia, parsePlatformMediaPath, PLATFORM_MEDIA_PATH } from "@/lib/partner-platform-media";

export const dynamic = "force-dynamic";

/** Public: backgrounds of the partner's sign-in page and his contract file. */
export async function GET(request: Request, { params }: { params: { partnerId: string; fileName: string } }) {
  const parsed = parsePlatformMediaPath(`${PLATFORM_MEDIA_PATH}/${params.partnerId}/${params.fileName}`);
  if (!parsed) return new Response(null, { status: 404 });
  const file = await getPlatformMedia(parsed.partnerId, parsed.fileName, request.headers.get("range")).catch(() => null);
  if (!file) return new Response(null, { status: 404 });
  return new Response(file.body, {
    status: file.status ?? 200,
    headers: {
      ...(file.headers ?? {}),
      "Content-Type": file.contentType,
      // Content-addressed: the bytes behind an address never change.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

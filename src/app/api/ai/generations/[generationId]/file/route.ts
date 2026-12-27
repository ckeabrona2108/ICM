import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { capMediaRange, readAiResultStorageKey, resolveAiResultFileType } from "@/lib/ai-result-storage";
import { readStoredSongDetails } from "@/lib/ai-song-details";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { streamStoredObject } from "@/lib/s3";
import { isModerationStaff } from "@/lib/staff-role";

export const dynamic = "force-dynamic";

const FILE_KIND_BY_SECTION: Record<string, string> = { image: "image", video: "video", audio: "audio", cover: "cover" };

// No model or vendor in the name: artists see our brand only.
function buildFileName(params: { section: string; createdAt: Date; extension: string }): string {
  const kind = FILE_KIND_BY_SECTION[params.section] ?? (/^stem-[a-z]+$/u.test(params.section) ? params.section : "ai");
  const date = params.createdAt.toISOString().slice(0, 10);
  return `icecreammusic-${kind}-${date}.${params.extension}`;
}

function contentDisposition(download: boolean, fileName: string): string {
  return `${download ? "attachment" : "inline"}; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/** Serves an AI Studio result to its owner (or an admin) from our storage; `?download=1` saves it as a file. */
export async function GET(request: Request, context: { params: { generationId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const generation = await prisma.ai_generations
    .findFirst({
      // The owner, or an admin picking examples in /admin/ai-generations.
      where: {
        id: context.params.generationId,
        ...(isModerationStaff(session.user.role) ? {} : { user_id: session.user.id })
      },
      select: { section: true, model_code: true, result_url: true, parameters: true, created_at: true }
    })
    .catch(() => null);
  if (!generation) {
    return NextResponse.json({ error: "Файл не найден." }, { status: 404 });
  }

  const searchParams = new URL(request.url).searchParams;
  const download = searchParams.get("download") === "1";
  // A song's extras: «cover» or «stem-vocals» etc.; nothing else than the result is served otherwise.
  const part = searchParams.get("part") ?? "";
  const song = part ? readStoredSongDetails(generation.parameters) : null;
  const stemName = part.startsWith("stem-") ? part.slice(5) : "";
  const storageKey = !part
    ? readAiResultStorageKey(generation.parameters)
    : part === "cover"
      ? song?.coverStorageKey ?? null
      : stemName
        ? song?.stems?.[stemName] ?? null
        : null;
  if (part && !storageKey) {
    return NextResponse.json({ error: "Файл не найден." }, { status: 404 });
  }
  const fileSection = part === "cover" ? "image" : generation.section;
  const range = capMediaRange(request.headers.get("range"));

  let body: ReadableStream | null = null;
  let status = 200;
  let contentType: string | null = null;
  let contentLength: number | null = null;
  let contentRange: string | null = null;
  let sourceForType = storageKey ?? "";

  if (storageKey) {
    let rangeNotSatisfiable = false;
    const stored = await streamStoredObject({ key: storageKey, range }).catch((error: unknown) => {
      rangeNotSatisfiable =
        typeof error === "object" && error !== null && "$metadata" in error &&
        Number((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode) === 416;
      return null;
    });
    if (rangeNotSatisfiable) {
      return new NextResponse(null, { status: 416 });
    }
    if (stored) {
      body = stored.body;
      status = stored.contentRange ? 206 : 200;
      contentType = stored.contentType;
      contentLength = stored.contentLength;
      contentRange = stored.contentRange;
    }
  }

  // Older results (made before we kept copies) still live on fal.ai's CDN: pass them through us.
  if (!body && !part && generation.result_url && /^https:\/\//iu.test(generation.result_url)) {
    const upstream = await fetch(generation.result_url, {
      headers: range ? { Range: range } : undefined,
      cache: "no-store"
    }).catch(() => null);
    if (upstream?.ok && upstream.body) {
      body = upstream.body;
      status = upstream.status;
      contentType = upstream.headers.get("content-type");
      const length = upstream.headers.get("content-length");
      contentLength = length ? Number(length) : null;
      contentRange = upstream.headers.get("content-range");
      sourceForType = generation.result_url;
    }
  }

  if (!body) {
    return NextResponse.json({ error: "Файл больше недоступен." }, { status: 404 });
  }

  const fileType = resolveAiResultFileType({
    section: fileSection,
    sourceUrl: sourceForType.startsWith("https://") ? sourceForType : `https://storage.local/${sourceForType}`,
    contentType
  });
  const headers = new Headers({
    "Content-Type": fileType.contentType,
    "Content-Disposition": contentDisposition(
      download,
      buildFileName({
        section: part === "cover" ? "cover" : stemName ? `stem-${stemName}` : generation.section,
        createdAt: generation.created_at,
        extension: fileType.extension
      })
    ),
    "Cache-Control": "private, max-age=3600",
    "Accept-Ranges": "bytes"
  });
  if (contentLength != null && Number.isFinite(contentLength)) headers.set("Content-Length", String(contentLength));
  if (contentRange) headers.set("Content-Range", contentRange);

  return new NextResponse(body, { status, headers });
}

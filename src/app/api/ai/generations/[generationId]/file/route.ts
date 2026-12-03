import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { readAiResultStorageKey, resolveAiResultFileType } from "@/lib/ai-result-storage";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { streamStoredObject } from "@/lib/s3";

export const dynamic = "force-dynamic";

function buildFileName(params: { modelCode: string; createdAt: Date; extension: string }): string {
  const model = params.modelCode.split("/").filter(Boolean).slice(0, 2).join("-").replace(/[^a-z0-9.-]+/giu, "-");
  const date = params.createdAt.toISOString().slice(0, 10);
  return `icecreammusic-${model || "ai"}-${date}.${params.extension}`;
}

function contentDisposition(download: boolean, fileName: string): string {
  return `${download ? "attachment" : "inline"}; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/** Serves an AI Studio result to its owner from our storage; `?download=1` saves it as a file. */
export async function GET(request: Request, context: { params: { generationId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const generation = await prisma.ai_generations
    .findFirst({
      where: { id: context.params.generationId, user_id: session.user.id },
      select: { section: true, model_code: true, result_url: true, parameters: true, created_at: true }
    })
    .catch(() => null);
  if (!generation) {
    return NextResponse.json({ error: "Файл не найден." }, { status: 404 });
  }

  const download = new URL(request.url).searchParams.get("download") === "1";
  const storageKey = readAiResultStorageKey(generation.parameters);
  const range = request.headers.get("range") ?? undefined;

  let body: ReadableStream | null = null;
  let status = 200;
  let contentType: string | null = null;
  let contentLength: number | null = null;
  let contentRange: string | null = null;
  let sourceForType = storageKey ?? "";

  if (storageKey) {
    const stored = await streamStoredObject({ key: storageKey, range }).catch(() => null);
    if (stored) {
      body = stored.body;
      status = stored.contentRange ? 206 : 200;
      contentType = stored.contentType;
      contentLength = stored.contentLength;
      contentRange = stored.contentRange;
    }
  }

  // Older results (made before we kept copies) still live on fal.ai's CDN: pass them through us.
  if (!body && generation.result_url && /^https:\/\//iu.test(generation.result_url)) {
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
    section: generation.section,
    sourceUrl: sourceForType.startsWith("https://") ? sourceForType : `https://storage.local/${sourceForType}`,
    contentType
  });
  const headers = new Headers({
    "Content-Type": fileType.contentType,
    "Content-Disposition": contentDisposition(
      download,
      buildFileName({ modelCode: generation.model_code, createdAt: generation.created_at, extension: fileType.extension })
    ),
    "Cache-Control": "private, max-age=3600",
    "Accept-Ranges": "bytes"
  });
  if (contentLength != null && Number.isFinite(contentLength)) headers.set("Content-Length", String(contentLength));
  if (contentRange) headers.set("Content-Range", contentRange);

  return new NextResponse(body, { status, headers });
}

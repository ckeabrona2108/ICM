import { uploadObjectToStorage } from "@/lib/s3";

/**
 * AI Studio results are copied from fal.ai's CDN into our own storage, so history and downloads
 * keep working after fal drops the file, and downloads come from our domain.
 */

const MAX_RESULT_BYTES = 300 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 120_000;

const EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/flac": "flac",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/aac": "aac"
};

const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  flac: "audio/flac",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac"
};

const FALLBACK_EXTENSION_BY_SECTION: Record<string, string> = {
  image: "png",
  video: "mp4",
  audio: "mp3"
};

function extensionFromUrl(url: string): string | null {
  try {
    const name = new URL(url).pathname.split("/").at(-1) ?? "";
    const dot = name.lastIndexOf(".");
    const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
    return extension in CONTENT_TYPE_BY_EXTENSION ? extension : null;
  } catch {
    return null;
  }
}

export function resolveAiResultFileType(params: {
  section: string;
  sourceUrl: string;
  contentType: string | null;
}): { extension: string; contentType: string } {
  const headerType = (params.contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const extension =
    EXTENSION_BY_CONTENT_TYPE[headerType] ??
    extensionFromUrl(params.sourceUrl) ??
    FALLBACK_EXTENSION_BY_SECTION[params.section] ??
    "bin";
  const contentType = EXTENSION_BY_CONTENT_TYPE[headerType]
    ? headerType
    : CONTENT_TYPE_BY_EXTENSION[extension] ?? "application/octet-stream";
  return { extension, contentType };
}

/** Owner-only storage key: the `private/<userId>/` root is readable by that user alone. */
export function buildAiResultStorageKey(userId: string, generationId: string, extension: string): string {
  return `private/${userId}/ai-studio/${generationId}.${extension}`;
}

/** The address the studio shows and downloads a result from (our route, not fal's CDN). */
export function buildAiResultFileUrl(generationId: string, download = false): string {
  return `/api/ai/generations/${generationId}/file${download ? "?download=1" : ""}`;
}

/** Copies a finished result from fal.ai into our storage. Returns null (and logs) when it cannot. */
export async function copyAiResultToStorage(params: {
  userId: string;
  generationId: string;
  section: string;
  sourceUrl: string;
}): Promise<{ storageKey: string; contentType: string } | null> {
  if (!/^https:\/\//iu.test(params.sourceUrl)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await fetch(params.sourceUrl, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) {
      throw new Error(`source responded ${response.status}`);
    }
    const declaredSize = Number(response.headers.get("content-length") ?? 0);
    if (declaredSize > MAX_RESULT_BYTES) {
      throw new Error(`file too large (${declaredSize} bytes)`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_RESULT_BYTES) {
      throw new Error(`unexpected file size (${bytes.byteLength} bytes)`);
    }

    const { extension, contentType } = resolveAiResultFileType({
      section: params.section,
      sourceUrl: params.sourceUrl,
      contentType: response.headers.get("content-type")
    });
    const storageKey = buildAiResultStorageKey(params.userId, params.generationId, extension);
    await uploadObjectToStorage({ key: storageKey, body: bytes, contentType });
    return { storageKey, contentType };
  } catch (error) {
    console.error("[ai-generation] result_copy_failed", {
      generationId: params.generationId,
      section: params.section,
      error: error instanceof Error ? error.message : String(error ?? "unknown")
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Storage key saved with a generation once its result was copied to us. */
export function readAiResultStorageKey(parameters: unknown): string | null {
  if (!parameters || typeof parameters !== "object" || Array.isArray(parameters)) return null;
  const value = (parameters as Record<string, unknown>).resultStorageKey;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

const MEDIA_CHUNK_BYTES = 1024 * 1024;

/**
 * Players ask for "bytes=0-" and stop reading after the first frames, which left the request open.
 * Six such requests use up the browser's connections to our site, and every other page waits.
 * Answering at most 1 MB per range request lets each one finish; the player asks for the next part.
 */
export function capMediaRange(header: string | null): string | undefined {
  const match = header?.match(/^bytes=(\d+)-(\d*)$/u);
  if (!match) return header ?? undefined;
  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : Number.POSITIVE_INFINITY;
  const end = Math.min(requestedEnd, start + MEDIA_CHUNK_BYTES - 1);
  return `bytes=${start}-${end}`;
}

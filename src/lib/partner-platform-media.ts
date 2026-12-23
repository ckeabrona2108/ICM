import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { readImageDimensions } from "@/lib/image-dimensions";
import { streamStoredObject, uploadObjectToStorage } from "@/lib/s3";

/**
 * Files a partner uploads for his platform: login backgrounds (pictures and short videos) and
 * the contract PDF. Public by design: the sign-in page and the contract are shown to anyone who
 * opens the partner's address. Named by content hash, so a file never changes under its address.
 */
export const PLATFORM_MEDIA_PATH = "/api/partner/platform/media";

export type PlatformMediaKind = "image" | "video" | "pdf";

const TYPES: Record<string, { ext: string; kind: PlatformMediaKind; max: number }> = {
  "image/jpeg": { ext: "jpg", kind: "image", max: 8 * 1024 * 1024 },
  "image/png": { ext: "png", kind: "image", max: 8 * 1024 * 1024 },
  "image/webp": { ext: "webp", kind: "image", max: 8 * 1024 * 1024 },
  "video/mp4": { ext: "mp4", kind: "video", max: 40 * 1024 * 1024 },
  "video/webm": { ext: "webm", kind: "video", max: 40 * 1024 * 1024 },
  "application/pdf": { ext: "pdf", kind: "pdf", max: 15 * 1024 * 1024 }
};
const CONTENT_TYPE_BY_EXT: Record<string, string> = Object.fromEntries(Object.entries(TYPES).map(([type, info]) => [info.ext, type]));

const uuid = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const pathPattern = new RegExp(`^${PLATFORM_MEDIA_PATH}/(${uuid})/([a-f0-9]{64}\\.(?:jpg|png|webp|mp4|webm|pdf))$`, "u");

export function isPlatformMediaPath(value: string): boolean {
  return pathPattern.test(value);
}

export function parsePlatformMediaPath(value: string): { partnerId: string; fileName: string } | null {
  const match = pathPattern.exec(value);
  return match ? { partnerId: match[1], fileName: match[2] } : null;
}

/**
 * Receipts of label expenses are private: stored apart from the public media and served only to
 * the label and to the artist the expense is on (see /api/partner/platform/receipt).
 */
export const PLATFORM_RECEIPT_PATH = "/api/partner/platform/receipt";
const receiptPattern = new RegExp(`^${PLATFORM_RECEIPT_PATH}/(${uuid})/([a-f0-9]{64}\\.(?:jpg|png|webp|pdf))$`, "u");

export function parsePlatformReceiptPath(value: string): { partnerId: string; fileName: string } | null {
  const match = receiptPattern.exec(value);
  return match ? { partnerId: match[1], fileName: match[2] } : null;
}

export function platformMediaLimitText(kind: PlatformMediaKind): string {
  return kind === "video" ? "40 МБ" : kind === "pdf" ? "15 МБ" : "8 МБ";
}

/** Checks the bytes, not only the declared type: a renamed file is refused. */
function sniff(body: Buffer, contentType: string): boolean {
  if (contentType === "application/pdf") return body.subarray(0, 5).toString("latin1") === "%PDF-";
  if (contentType === "video/mp4") return body.subarray(4, 8).toString("latin1") === "ftyp";
  if (contentType === "video/webm") return body.readUInt32BE(0) === 0x1a45dfa3;
  const dims = readImageDimensions(body);
  return Boolean(dims?.width && dims.height);
}

export async function readPlatformMediaUpload(
  request: Request
): Promise<{ body: Buffer; contentType: string; ext: string; kind: PlatformMediaKind } | { status: number; error: string }> {
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const info = TYPES[contentType];
  if (!info || !request.body) return { status: 415, error: "Подходят картинки JPEG/PNG/WebP, видео MP4/WebM и договор PDF." };
  const tooBig = { status: 413, error: `Файл больше ${platformMediaLimitText(info.kind)}.` };
  if (Number(request.headers.get("content-length")) > info.max) return tooBig;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      length += next.value.length;
      if (length > info.max) {
        await reader.cancel();
        return tooBig;
      }
      chunks.push(next.value);
    }
  } catch {
    return { status: 400, error: "Не удалось получить файл." };
  }
  const body = Buffer.concat(chunks, length);
  if (body.length < 16 || !sniff(body, contentType)) return { status: 415, error: "Файл повреждён или это не тот формат." };
  return { body, contentType, ext: info.ext, kind: info.kind };
}

/** Local runs on the test database keep files on disk instead of the real storage. */
function localRoot(): string | null {
  if (process.env.NODE_ENV === "production") return null;
  if (!process.env.DATABASE_URL?.includes("127.0.0.1:55432")) return null;
  return path.join(process.cwd(), ".next", "platform-media");
}

const storageKey = (partnerId: string, fileName: string, privateFile = false) => `${privateFile ? "partner-platform-private" : "partner-platform-media"}/${partnerId}/${fileName}`;

export async function savePlatformMedia(partnerId: string, file: { body: Buffer; contentType: string; ext: string }, options: { private?: boolean } = {}): Promise<string> {
  const fileName = `${createHash("sha256").update(file.body).digest("hex")}.${file.ext}`;
  const key = storageKey(partnerId, fileName, options.private);
  const root = localRoot();
  if (root) {
    const target = path.join(root, key);
    await mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, file.body);
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  } else {
    await uploadObjectToStorage({ key, body: file.body, contentType: file.contentType });
  }
  return `${options.private ? PLATFORM_RECEIPT_PATH : PLATFORM_MEDIA_PATH}/${partnerId}/${fileName}`;
}

export async function getPlatformMedia(
  partnerId: string,
  fileName: string,
  range?: string | null,
  options: { private?: boolean } = {}
): Promise<{ body: BodyInit; contentType: string; status?: number; headers?: Record<string, string> } | null> {
  const ext = fileName.split(".").pop() ?? "";
  const contentType = CONTENT_TYPE_BY_EXT[ext] ?? "application/octet-stream";
  const root = localRoot();
  if (root) {
    const body = await readFile(path.join(root, storageKey(partnerId, fileName, options.private))).catch(() => null);
    return body ? { body: new Uint8Array(body), contentType } : null;
  }
  const remote = await streamStoredObject({ key: storageKey(partnerId, fileName, options.private), range: range ?? undefined });
  if (!remote) return null;
  const headers: Record<string, string> = { "Accept-Ranges": "bytes" };
  if (remote.contentRange) headers["Content-Range"] = remote.contentRange;
  if (remote.contentLength) headers["Content-Length"] = String(remote.contentLength);
  return { body: remote.body, contentType, status: remote.contentRange ? 206 : 200, headers };
}

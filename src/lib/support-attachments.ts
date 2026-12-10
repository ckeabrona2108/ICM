import { readImageDimensions } from "@/lib/image-dimensions";

// Screenshots in support messages. The picture lives in our storage under support/<userId>/<id>.<ext>
// (private: served only to its owner and admins by /api/support/images/...), and the message body keeps
// a marker line [[img:<key>]], so no new table or column is needed.

export const SUPPORT_IMAGE_LIMITS = {
  /** Per message: a handful of screenshots, not an album. */
  perMessage: 5,
  /** After the browser shrinks it a screenshot is ~100–400 KB; the cap stops raw camera photos. */
  maxBytes: 3 * 1024 * 1024,
  /** The browser shrinks the long side to this before uploading. */
  maxSidePx: 1600
} as const;

const EXTENSION_BY_TYPE: Record<string, "jpg" | "png" | "webp"> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};

export const SUPPORT_IMAGE_CONTENT_TYPE: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const KEY_PATTERN = new RegExp(`^support/(${UUID})/(${UUID})\\.(jpg|png|webp)$`, "u");
const MARKER_PATTERN = new RegExp(`\\[\\[img:(support/${UUID}/${UUID}\\.(?:jpg|png|webp))\\]\\]`, "gu");

export function supportImageExtension(contentType: string): "jpg" | "png" | "webp" | null {
  return EXTENSION_BY_TYPE[contentType.trim().toLowerCase()] ?? null;
}

export function buildSupportImageKey(userId: string, fileId: string, extension: "jpg" | "png" | "webp"): string {
  return `support/${userId}/${fileId}.${extension}`;
}

export function parseSupportImageKey(key: string): { userId: string; fileId: string; extension: string } | null {
  const match = KEY_PATTERN.exec(key);
  return match ? { userId: match[1]!, fileId: match[2]!, extension: match[3]! } : null;
}

/** The address the chat shows a screenshot from (our route checks who asks). */
export function supportImageUrl(key: string): string {
  const parsed = parseSupportImageKey(key);
  return parsed ? `/api/support/images/${parsed.userId}/${parsed.fileId}.${parsed.extension}` : "";
}

export function supportImageMarker(key: string): string {
  return `[[img:${key}]]`;
}

/** Splits a stored body into its text and the screenshots it carries. */
export function splitSupportBody(body: string): { text: string; images: string[] } {
  const images = [...body.matchAll(MARKER_PATTERN)].map((match) => match[1]!);
  const text = body.replace(MARKER_PATTERN, "").replace(/\n{3,}/gu, "\n\n").trim();
  return { text, images };
}

/** Text for notifications and previews: markers become «📎 Скриншот». */
export function supportBodyPreview(body: string): string {
  const { text, images } = splitSupportBody(body);
  if (!images.length) return text;
  const note = images.length === 1 ? "📎 Скриншот" : `📎 Скриншоты: ${images.length}`;
  return text ? `${text}\n${note}` : note;
}

/**
 * The body a user sends: their text plus markers of their own screenshots only (a marker pointing to
 * someone else's file, a broken one or one over the per-message limit is dropped).
 */
export function sanitizeSupportBody(body: string, userId: string): string {
  const { text, images } = splitSupportBody(body);
  const own = [...new Set(images)]
    .filter((key) => parseSupportImageKey(key)?.userId === userId)
    .slice(0, SUPPORT_IMAGE_LIMITS.perMessage);
  return [text, ...own.map(supportImageMarker)].filter(Boolean).join("\n");
}

/** Joins text and freshly stored screenshots into one body. */
export function composeSupportBody(text: string, keys: string[]): string {
  return [text.trim(), ...keys.slice(0, SUPPORT_IMAGE_LIMITS.perMessage).map(supportImageMarker)].filter(Boolean).join("\n");
}

export type SupportImageCheck = { ok: true; extension: "jpg" | "png" | "webp" } | { ok: false; error: string };

/** A real picture of an allowed type and size: the header is read, the declared type is not trusted. */
export function checkSupportImage(bytes: Uint8Array, contentType: string): SupportImageCheck {
  if (bytes.byteLength === 0) return { ok: false, error: "Пустой файл." };
  if (bytes.byteLength > SUPPORT_IMAGE_LIMITS.maxBytes) return { ok: false, error: "Картинка больше 3 МБ." };
  const sniffed = sniffImageExtension(bytes);
  const extension = sniffed ?? supportImageExtension(contentType);
  if (!sniffed || !extension) return { ok: false, error: "Можно прикрепить только картинку: JPG, PNG или WEBP." };
  if (!readImageDimensions(bytes)) return { ok: false, error: "Не удалось прочитать картинку." };
  return { ok: true, extension: sniffed };
}

function sniffImageExtension(bytes: Uint8Array): "jpg" | "png" | "webp" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.byteLength > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  return null;
}

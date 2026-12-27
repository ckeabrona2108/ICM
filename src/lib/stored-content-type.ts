// The type of a stored file as we tell it to the browser. Never what the uploader claimed: a page with
// a script saved as "cover.png" would otherwise open on our own address and act as whoever looks at it.

const BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jpe: "image/jpeg",
  jfif: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  flac: "audio/flac",
  aac: "audio/aac",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  aif: "audio/aiff",
  aiff: "audio/aiff",
  mp4: "video/mp4",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  webm: "video/webm",
  pdf: "application/pdf"
};
const SAFE = new Set(Object.values(BY_EXTENSION));

/** A type that cannot run code: by the name of the file, then the saved one if it is a plain media type. */
export function safeStoredContentType(key: string, storedType?: string | null): string {
  const name = key.split("/").at(-1) ?? "";
  const extension = name.includes(".") ? name.split(".").at(-1)!.toLowerCase() : "";
  const known = Object.hasOwn(BY_EXTENSION, extension) ? BY_EXTENSION[extension] : undefined;
  if (known) return known;
  const stored = (storedType ?? "").split(";", 1)[0]!.trim().toLowerCase();
  return SAFE.has(stored) ? stored : "application/octet-stream";
}

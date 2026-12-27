import { uploadBrowserBlobToStorage } from "@/lib/browser-storage-upload";
import { checkVideoShotFileLength } from "@/lib/video-shot-duration";

/** Browser side of a video shot: check the file, upload it, hand it to the release. */

export const VIDEO_SHOT_ACCEPT = ".mp4,.mov,video/mp4,video/quicktime";
const MAX_BYTES = 200 * 1024 * 1024;

function contentTypeFor(file: File): string | null {
  const name = file.name.toLowerCase();
  if (name.endsWith(".mp4")) return "video/mp4";
  if (name.endsWith(".mov")) return "video/quicktime";
  return null;
}

function safeFileName(name: string): string {
  return name.trim().replace(/[^a-zA-Z0-9._-]+/gu, "_").replace(/_+/gu, "_").slice(0, 120) || "video.mp4";
}

/** What is wrong with the file, in words for the artist, or null. */
export async function checkVideoShotFile(file: File): Promise<string | null> {
  if (!contentTypeFor(file)) return "Подойдёт видео в формате MP4 или MOV.";
  if (file.size > MAX_BYTES) return "Файл больше 200 МБ.";
  return checkVideoShotFileLength(file);
}

export async function sendVideoShot(params: {
  releaseId: string;
  trackId: string;
  file: File;
  /** A new shot on a released track, not a replacement of a rejected one. */
  add?: boolean;
  onProgress: (percent: number) => void;
}): Promise<{ confirmationUrl?: string }> {
  const { file } = params;
  const contentType = contentTypeFor(file) ?? "video/mp4";
  const uploaded = await uploadBrowserBlobToStorage({
    fileName: safeFileName(file.name),
    contentType,
    kind: "audio",
    blob: file,
    onProgress: (loaded, total) => params.onProgress(total > 0 ? Math.round((loaded / total) * 100) : 0)
  });
  const response = await fetch(`/api/releases/${params.releaseId}/video-shot`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      trackId: params.trackId,
      ...(params.add ? { add: true } : {}),
      file: { storageKey: uploaded.key, url: uploaded.publicUrl ?? "", fileName: file.name, contentType, sizeBytes: file.size }
    })
  });
  const payload = (await response.json().catch(() => null)) as { error?: string; confirmationUrl?: string } | null;
  if (!response.ok) throw new Error(payload?.error ?? "Не удалось сохранить видеошот.");
  return { confirmationUrl: payload?.confirmationUrl };
}

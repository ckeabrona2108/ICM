"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Upload } from "lucide-react";

import { uploadBrowserBlobToStorage } from "@/lib/browser-storage-upload";
import { checkVideoShotFileLength, VIDEO_SHOT_LENGTH_HINT } from "@/lib/video-shot-duration";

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

/**
 * A video shot an admin rejected: the reason and a button to upload a new file. The new file goes
 * straight to the admins (no moderation of the whole release, no second payment).
 */
export function VideoShotRejectionNotice({
  releaseId,
  rejection
}: {
  releaseId: string;
  rejection: { trackId: string; trackNumber: number; trackTitle: string; message: string };
}) {
  const router = useRouter();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  const upload = async (file: File) => {
    const contentType = contentTypeFor(file);
    if (!contentType) {
      setError("Подойдёт видео в формате MP4 или MOV.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Файл больше 200 МБ.");
      return;
    }
    const lengthProblem = await checkVideoShotFileLength(file);
    if (lengthProblem) {
      setError(lengthProblem);
      return;
    }
    setError(null);
    setProgress(0);
    try {
      const uploaded = await uploadBrowserBlobToStorage({
        fileName: safeFileName(file.name),
        contentType,
        kind: "audio",
        blob: file,
        onProgress: (loaded, total) => setProgress(total > 0 ? Math.round((loaded / total) * 100) : 0)
      });
      const response = await fetch(`/api/releases/${releaseId}/video-shot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trackId: rejection.trackId,
          file: {
            storageKey: uploaded.key,
            url: uploaded.publicUrl ?? "",
            fileName: file.name,
            contentType,
            sizeBytes: file.size
          }
        })
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось сохранить видеошот.");
      setDone(true);
      router.refresh();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Не удалось загрузить видео.");
    } finally {
      setProgress(null);
    }
  };

  if (done) {
    return (
      <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-400/20 bg-emerald-500/[0.06] px-2.5 py-2 text-[12.5px] text-emerald-100/90">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" strokeWidth={2} />
        Новый видеошот к треку «{rejection.trackTitle}» загружен. Мы проверим его и отправим на площадку.
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-lg border border-amber-500/18 bg-amber-500/[0.05] px-2.5 py-2">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-400/90" strokeWidth={2} />
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-amber-100">
            Видеошот к треку «{rejection.trackTitle}» не подошёл
          </p>
          <p className="mt-0.5 text-[12.5px] text-amber-100/75">{rejection.message}</p>
          <p className="mt-0.5 text-[12px] text-white/45">Загрузите новый файл — платить ещё раз не нужно.</p>
          <p className="mt-0.5 text-[12px] text-white/45">MP4 или MOV, вертикальное 9:16, от 720×1280. {VIDEO_SHOT_LENGTH_HINT}.</p>
          <input
            ref={inputRef}
            type="file"
            accept=".mp4,.mov,video/mp4,video/quicktime"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
          <button
            type="button"
            disabled={progress !== null}
            onClick={() => inputRef.current?.click()}
            className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-400/90 px-3 text-[12.5px] font-semibold text-black transition hover:bg-amber-300 active:scale-[0.97] disabled:opacity-60"
          >
            {progress !== null ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {progress !== null ? `Загружаем… ${progress}%` : "Загрузить новый видеошот"}
          </button>
          {error ? <p className="mt-1.5 text-[12px] text-rose-300">{error}</p> : null}
        </div>
      </div>
    </div>
  );
}

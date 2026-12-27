"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Clapperboard, Loader2, Upload, X } from "lucide-react";

import { VIDEO_SHOT_LENGTH_HINT } from "@/lib/video-shot-duration";
import { checkVideoShotFile, sendVideoShot, VIDEO_SHOT_ACCEPT } from "@/lib/video-shot-upload";
import { cn } from "@/lib/utils";

export interface VideoShotTrackOption {
  trackId: string;
  num: number;
  title: string;
}

/**
 * Adds a video shot to a released track: pick a file, send. No draft and no second moderation of
 * the release; the shot goes straight to our check. `tracks` are the ones without a shot yet.
 */
export function AddVideoShotDialog({
  open,
  releaseId,
  tracks,
  initialTrackId,
  onClose
}: {
  open: boolean;
  releaseId: string;
  tracks: VideoShotTrackOption[];
  initialTrackId: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = React.useState(false);
  const [trackId, setTrackId] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [price, setPrice] = React.useState<number | null>(null);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);
  const busy = progress !== null;
  const firstTrackId = tracks[0]?.trackId ?? "";

  React.useEffect(() => setMounted(true), []);

  React.useEffect(() => {
    if (!open) return;
    setTrackId(initialTrackId ?? firstTrackId);
    setFile(null);
    setError(null);
    setDone(false);
    closeRef.current?.focus();
    // Only when the window opens: a refresh behind it must not reset the choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  React.useEffect(() => {
    if (!open || !trackId || done) return;
    const controller = new AbortController();
    setPrice(null);
    fetch(`/api/releases/${releaseId}/video-shot?trackId=${encodeURIComponent(trackId)}`, {
      cache: "no-store",
      signal: controller.signal
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as { amountRub?: number; error?: string } | null;
        if (!response.ok || typeof payload?.amountRub !== "number") {
          throw new Error(payload?.error ?? "Не удалось узнать стоимость. Обновите страницу.");
        }
        setPrice(payload.amountRub);
      })
      .catch((loadError) => {
        if (!controller.signal.aborted) setError(loadError instanceof Error ? loadError.message : "Обновите страницу.");
      });
    return () => controller.abort();
  }, [open, releaseId, trackId, done]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  const pick = async (next: File) => {
    const problem = await checkVideoShotFile(next);
    setError(problem);
    setFile(problem ? null : next);
  };

  const send = async () => {
    if (!file || !trackId || busy) return;
    setError(null);
    setProgress(0);
    try {
      const result = await sendVideoShot({ releaseId, trackId, file, add: true, onProgress: setProgress });
      if (result.confirmationUrl) {
        window.location.assign(result.confirmationUrl);
        return;
      }
      setDone(true);
      setProgress(null);
      router.refresh();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Не удалось загрузить видео.");
      setProgress(null);
    }
  };

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[110] bg-black/65 backdrop-blur-[2px]"
          />
          <div className="fixed inset-0 z-[120] grid place-items-center overflow-y-auto p-4" onClick={() => (busy ? undefined : onClose())}>
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Добавить видеошот"
              onClick={(event) => event.stopPropagation()}
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: 8 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="w-[min(92vw,460px)] rounded-2xl border border-white/10 bg-[#151516] p-5 shadow-2xl sm:p-6"
            >
              <div className="flex items-center gap-3">
                <h3 className="min-w-0 flex-1 text-[19px] font-semibold tracking-[-0.02em] text-white">
                  {done ? "Видеошот отправлен" : "Добавить видеошот"}
                </h3>
                <button
                  ref={closeRef}
                  type="button"
                  aria-label="Закрыть"
                  disabled={busy}
                  onClick={onClose}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/55 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {done ? (
                <>
                  <p className="mt-3 flex items-start gap-2.5 text-[14px] leading-6 text-white/75">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
                    Мы проверим видео и отправим его на площадку. С самим релизом ничего делать не нужно.
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="mt-5 h-11 w-full rounded-xl bg-white/[0.08] text-[14px] font-semibold text-white transition hover:bg-white/[0.12] active:scale-[0.98]"
                  >
                    Готово
                  </button>
                </>
              ) : (
                <>
                  {tracks.length > 1 ? (
                    <div className="mt-4 max-h-[180px] space-y-1 overflow-y-auto" role="radiogroup" aria-label="Трек">
                      {tracks.map((track) => (
                        <button
                          key={track.trackId}
                          type="button"
                          role="radio"
                          aria-checked={track.trackId === trackId}
                          disabled={busy}
                          onClick={() => {
                            setError(null);
                            setTrackId(track.trackId);
                          }}
                          className={cn(
                            "flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 text-left text-[14px] transition-colors duration-150",
                            track.trackId === trackId ? "bg-[#7b61ff]/20 font-semibold text-white" : "text-white/70 hover:bg-white/[0.05]"
                          )}
                        >
                          <span className="w-5 shrink-0 tabular-nums text-white/50">{track.num}</span>
                          <span className="truncate">{track.title}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 truncate text-[14px] text-white/65">Трек «{tracks[0]?.title}»</p>
                  )}

                  <input
                    ref={inputRef}
                    type="file"
                    accept={VIDEO_SHOT_ACCEPT}
                    aria-label="Файл видеошота"
                    className="hidden"
                    onChange={(event) => {
                      const next = event.target.files?.[0];
                      event.target.value = "";
                      if (next) void pick(next);
                    }}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => inputRef.current?.click()}
                    className="mt-4 flex w-full items-center gap-3 rounded-xl border border-dashed border-white/[0.18] px-4 py-4 text-left transition-colors duration-150 hover:border-white/35 disabled:opacity-60"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[11px] bg-[#7b61ff]/15 text-[#b9a8ff]">
                      {file ? <Clapperboard className="h-5 w-5" /> : <Upload className="h-5 w-5" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-semibold text-white">{file ? file.name : "Выбрать видео"}</span>
                      <span className="mt-0.5 block text-[12.5px] leading-[1.45] text-white/55">
                        {file ? "Нажмите, чтобы выбрать другое" : `MP4 или MOV, вертикальное 9:16, от 720×1280. ${VIDEO_SHOT_LENGTH_HINT}.`}
                      </span>
                    </span>
                  </button>

                  {error ? (
                    <p role="alert" className="mt-3 text-[13px] leading-5 text-rose-300">
                      {error}
                    </p>
                  ) : null}

                  <button
                    type="button"
                    disabled={!file || price === null || busy}
                    onClick={() => void send()}
                    className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#7b61ff] text-[14px] font-semibold text-white transition hover:bg-[#8b74ff] active:scale-[0.98] disabled:opacity-45"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {busy ? `Загружаем… ${progress}%` : price ? `Оплатить ${price} ₽ и отправить` : "Отправить"}
                  </button>
                  <p className="mt-3 text-[12.5px] leading-[1.5] text-white/50">
                    {price ? "С тарифом PRO видеошоты бесплатные. " : ""}
                    Релиз не уйдёт на повторную модерацию и останется на площадках.
                  </p>
                </>
              )}
            </motion.div>
          </div>
        </>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}

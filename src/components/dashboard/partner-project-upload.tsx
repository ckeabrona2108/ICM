"use client";

import { FileUp, Loader2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_PROJECT_FILE_BYTES, type ProjectAction } from "@/lib/partner-project-schema";

export type ProjectUploadSpec = Extract<ProjectAction, { action: "upload" }>;
export type ProjectFileKind = ProjectUploadSpec["kind"];

const kinds = [
  { value: "source", label: "Исходник" },
  { value: "reference", label: "Референс" },
  { value: "result", label: "Результат" }
];
const mimeByExtension: Record<string, string> = {
  wav: "audio/wav", flac: "audio/flac", mp3: "audio/mpeg", zip: "application/zip",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  pdf: "application/pdf"
};
const inputClass = "ux-control min-w-0 font-normal";

type UploadTarget = { fileId: string; url: string; headers: Record<string, string> };

function putFile(target: UploadTarget, file: File, signal: AbortSignal, progress: (value: number) => void) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Загрузка отменена.", "AbortError"));
      return;
    }
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    xhr.open("PUT", target.url);
    for (const [name, value] of Object.entries(target.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) progress(Math.round((event.loaded / event.total) * 100));
    });
    xhr.addEventListener("loadend", () => signal.removeEventListener("abort", abort));
    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error("Хранилище не приняло файл. Повторите загрузку."));
    });
    xhr.addEventListener("error", () => reject(new Error("Соединение с хранилищем прервано. Повторите загрузку.")));
    xhr.addEventListener("abort", () => reject(new DOMException("Загрузка отменена.", "AbortError")));
    signal.addEventListener("abort", abort, { once: true });
    xhr.send(file);
  });
}

export function PartnerProjectUpload({
  prepare, finish, onComplete, versionOnly = false
}: {
  prepare: (input: ProjectUploadSpec, signal: AbortSignal) => Promise<UploadTarget>;
  finish: (fileId: string) => Promise<unknown>;
  onComplete: () => void;
  versionOnly?: boolean;
}) {
  const active = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<ProjectFileKind>("source");
  const [phase, setPhase] = useState<"idle" | "upload" | "verify">("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  function choose(chosen: File | undefined) {
    setError(null);
    if (!chosen) return;
    if (!chosen.size) return setError("Файл пустой.");
    if (chosen.size > MAX_PROJECT_FILE_BYTES) return setError("Максимальный размер файла — 200 МиБ.");
    const mime = mimeByExtension[chosen.name.split(".").pop()?.toLowerCase() ?? ""];
    if (!mime || (versionOnly && !mime.startsWith("audio/"))) {
      return setError(versionOnly ? "Для версии нужен WAV, FLAC или MP3." : "Подходят WAV, FLAC, MP3, ZIP, изображения и PDF.");
    }
    setFile(chosen);
    setLabel(chosen.name.replace(/\.[^.]+$/u, "").slice(0, 120));
    setKind(versionOnly ? "version" : "source");
  }

  function reset() {
    setFile(null);
    setLabel("");
    if (picker.current) picker.current.value = "";
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current || !file) return;
    const mime = mimeByExtension[file.name.split(".").pop()?.toLowerCase() ?? ""];
    const controller = new AbortController();
    active.current = controller;
    setError(null);
    setProgress(0);
    setPhase("upload");
    try {
      const target = await prepare({
        action: "upload", name: file.name, sizeBytes: file.size, mime, kind: versionOnly ? "version" : kind,
        label: label.trim(), comment: ""
      }, controller.signal);
      await putFile(target, file, controller.signal, setProgress);
      setPhase("verify");
      await finish(target.fileId);
      reset();
      onComplete();
    } catch (failure) {
      setError(controller.signal.aborted
        ? "Загрузка отменена. Можно попробовать ещё раз."
        : failure instanceof Error ? failure.message : "Не удалось загрузить файл.");
    } finally {
      active.current = null;
      setPhase("idle");
    }
  }

  const accept = versionOnly ? ".wav,.flac,.mp3" : ".wav,.flac,.mp3,.zip,.jpg,.jpeg,.png,.webp,.gif,.pdf";
  return (
    <form className="space-y-3" onSubmit={(event) => void upload(event)}>
      <input ref={picker} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-label={versionOnly ? "Аудиофайл версии" : "Файл проекта"} onChange={(event) => choose(event.target.files?.[0])} />
      {!file ? (
        <button
          type="button"
          onClick={() => picker.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            choose(event.dataTransfer.files?.[0]);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 px-4 py-4 text-sm font-medium text-white/70 transition hover:border-white/30 hover:bg-white/[0.03] hover:text-white"
        >
          <Upload className="size-4" aria-hidden /> {versionOnly ? "Загрузить версию" : "Загрузить файл"}
          <span className="hidden text-white/40 sm:inline">· до 200 МиБ</span>
        </button>
      ) : (
        <fieldset disabled={phase !== "idle"} className="space-y-3 rounded-2xl bg-white/[0.04] p-3">
          <div className="flex items-center gap-2">
            <FileUp className="size-4 shrink-0 text-white/50" aria-hidden />
            <Input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              maxLength={120}
              aria-label="Название файла"
              placeholder="Например, Mix V2"
              className={`${inputClass} h-9`}
            />
            <button type="button" onClick={reset} className="grid size-9 shrink-0 place-items-center rounded-lg text-white/50 hover:bg-white/[0.08] hover:text-white" aria-label="Убрать файл">
              <X className="size-4" aria-hidden />
            </button>
          </div>
          {!versionOnly ? (
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Что это за файл">
              {kinds.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={kind === option.value}
                  onClick={() => setKind(option.value as ProjectFileKind)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${kind === option.value ? "bg-white text-[#12131b]" : "bg-white/[0.06] text-white/70 hover:bg-white/[0.1]"}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
          {phase === "idle" ? (
            <Button type="submit" className="ux-button-primary w-full sm:w-auto"><Upload aria-hidden /> Загрузить</Button>
          ) : (
            <div className="flex items-center gap-3" role="status">
              {phase === "upload" ? (
                <>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10" aria-label={`Загружено ${progress}%`}>
                    <div className="h-full rounded-full bg-[var(--ux-accent)] transition-[width]" style={{ width: `${progress}%` }} />
                  </div>
                  <span className="w-10 text-right text-xs tabular-nums text-white/60">{progress}%</span>
                  <button type="button" onClick={() => active.current?.abort()} className="text-xs text-white/60 hover:text-white">Отмена</button>
                </>
              ) : <span className="flex items-center gap-2 text-sm text-white/65"><Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Проверяем файл</span>}
            </div>
          )}
        </fieldset>
      )}
      {error ? <p role="alert" className="text-sm text-rose-300">{error}</p> : null}
    </form>
  );
}

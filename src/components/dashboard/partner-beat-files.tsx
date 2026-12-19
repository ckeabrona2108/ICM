"use client";

import { FileAudio, Loader2, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  BEAT_FILE_EXTENSIONS,
  BEAT_FILE_KINDS,
  BEAT_FILE_LABELS,
  formatBytes,
  type BeatFileInfo,
  type BeatFileKind
} from "@/lib/beat-store-shared";

export type BeatFilesState = { files: Partial<Record<BeatFileKind, BeatFileInfo>>; soldOut: boolean };

const hints: Record<BeatFileKind, string> = {
  preview: "Играет на витрине вместо ссылки",
  mp3: "Получит покупатель MP3-лицензии",
  wav: "Получит покупатель WAV-лицензии",
  trackout: "Дорожки в одном ZIP, до 500 МБ"
};

async function call(body: unknown) {
  const response = await fetch("/api/partner/beats/files", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
  const result = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !result) throw new Error(typeof result?.error === "string" ? result.error : "Не удалось сохранить файл.");
  return result;
}

/** Sends the file straight to storage by a signed address, with progress. */
function put(url: string, headers: Record<string, string>, file: File, onProgress: (share: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(new Error("Загрузка прервалась. Попробуйте ещё раз.")));
    request.onerror = () => reject(new Error("Загрузка прервалась. Проверьте интернет и попробуйте ещё раз."));
    request.send(file);
  });
}

/**
 * Files of a beat on sale. They stay private: the tagged preview plays on the showcase, the rest the buyer
 * downloads by a personal link once you confirm payment, only the files of the licence they bought.
 */
export function PartnerBeatFiles({ beatId, state, onChange, kinds = BEAT_FILE_KINDS, bare = false, onBusy }: {
  beatId: string;
  state?: BeatFilesState;
  onChange: (state: BeatFilesState) => void;
  /** Only the files the partner's licences give; the tagged preview always. */
  kinds?: readonly BeatFileKind[];
  /** Without the frame and the note: inside the beat's window. */
  bare?: boolean;
  onBusy?: (busy: boolean) => void;
}) {
  const [busy, setBusy] = useState<{ kind: BeatFileKind; share: number } | null>(null);
  const [error, setError] = useState("");
  const inputs = useRef<Partial<Record<BeatFileKind, HTMLInputElement | null>>>({});
  const files = state?.files ?? {};

  async function upload(kind: BeatFileKind, file: File) {
    setError("");
    setBusy({ kind, share: 0 });
    onBusy?.(true);
    try {
      const started = await call({ action: "start", beatId, kind, fileName: file.name, sizeBytes: file.size });
      await put(String(started.url), started.headers as Record<string, string>, file, (share) => setBusy({ kind, share }));
      const finished = await call({ action: "finish", beatId, kind, fileId: started.fileId, fileName: file.name, sizeBytes: file.size });
      onChange({ soldOut: Boolean(state?.soldOut), files: { ...files, [kind]: finished.file as BeatFileInfo } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось загрузить файл.");
    } finally {
      setBusy(null);
      onBusy?.(false);
    }
  }

  async function remove(kind: BeatFileKind) {
    if (!window.confirm(`Удалить файл «${files[kind]?.name}»? Покупатели, которым он уже выдан, больше не смогут его скачать.`)) return;
    setError("");
    setBusy({ kind, share: 0 });
    try {
      await call({ action: "remove", beatId, kind });
      const next = { ...files };
      delete next[kind];
      onChange({ soldOut: Boolean(state?.soldOut), files: next });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось удалить файл.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={bare ? "w-full" : "mt-3 w-full rounded-2xl border border-white/10 bg-white/[0.025] p-3"}>
      {bare ? null : (
        <p className="mb-2 text-xs leading-relaxed text-white/55">
          Файлы хранятся закрыто. Покупатель скачает только файлы своей лицензии по личной ссылке — после того как вы нажмёте
          «Оплачено — выдать файлы» в заявке.{state?.soldOut ? " Полные права на этот бит проданы: на витрине он отмечен «Продан»." : ""}
        </p>
      )}
      <ul className="grid gap-2">
        {BEAT_FILE_KINDS.filter((kind) => kind === "preview" || kinds.includes(kind)).map((kind) => {
          const file = files[kind];
          const loading = busy?.kind === kind;
          const extension = BEAT_FILE_EXTENSIONS[kind];
          return (
            <li key={kind} className="flex min-w-0 items-center gap-3 rounded-xl border border-white/[0.08] bg-black/20 p-2.5">
              <FileAudio aria-hidden className={`size-5 shrink-0 ${file ? "text-emerald-300" : "text-white/35"}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-white">{BEAT_FILE_LABELS[kind]}</p>
                <p className="truncate text-xs text-white/50">
                  {loading && busy.share > 0 ? `Загружаем… ${Math.round(busy.share * 100)}%` : file ? `${file.name} · ${formatBytes(file.size)}` : hints[kind]}
                </p>
              </div>
              <input
                ref={(node) => { inputs.current[kind] = node; }}
                type="file"
                hidden
                accept={extension === "zip" ? ".zip,application/zip" : extension === "wav" ? ".wav,audio/wav" : ".mp3,audio/mpeg"}
                aria-label={`${BEAT_FILE_LABELS[kind]}: выбрать файл`}
                onChange={(event) => {
                  const picked = event.target.files?.[0];
                  event.target.value = "";
                  if (picked) void upload(kind, picked);
                }}
              />
              {loading ? <Loader2 aria-label="Загрузка" className="size-4 shrink-0 animate-spin text-white/60" /> : (
                <div className="flex shrink-0 gap-1">
                  <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => inputs.current[kind]?.click()}
                    aria-label={`${file ? "Заменить" : "Загрузить"}: ${BEAT_FILE_LABELS[kind]}`}>
                    <Upload aria-hidden /> {file ? "Заменить" : "Загрузить"}
                  </Button>
                  {file ? (
                    <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void remove(kind)}
                      aria-label={`Удалить: ${BEAT_FILE_LABELS[kind]}`}>
                      <Trash2 aria-hidden />
                    </Button>
                  ) : null}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error ? <p role="alert" className="mt-2 text-sm text-red-300">{error}</p> : null}
    </div>
  );
}

"use client";

import * as React from "react";
import { FolderOpen, Loader2, Pause, Play, Upload } from "lucide-react";

import { matchAudioFiles, type AudioTargetTrack } from "@/lib/audio-file-match";
import { cn } from "@/lib/utils";

const MAX_BYTES = 80 * 1024 * 1024;
const QUIET = "text-[12.5px] text-[#a99bff] hover:text-white disabled:opacity-50";

interface Picked {
  id: string;
  path: string;
  file: File;
}
type UploadState = "waiting" | "busy" | "done" | { error: string };

/** Everything inside dropped files and folders, with the folder names: they tell the release. */
async function readDropped(items: DataTransferItemList): Promise<Array<{ file: File; path: string }>> {
  const out: Array<{ file: File; path: string }> = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      out.push({ file, path: entry.fullPath });
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // The browser hands a folder over in portions.
    for (;;) {
      const part = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (part.length === 0) return;
      for (const child of part) await walk(child);
    }
  };
  // The list empties after the first wait: take the entries at once.
  const entries = [...items].map((item) => item.webkitGetAsEntry()).filter((entry): entry is FileSystemEntry => entry !== null);
  for (const entry of entries) await walk(entry);
  return out;
}

/** Masters downloaded from Zvonko in one go: laid out over the tracks by name, checked by a person, then uploaded. */
export function AdminAudioBatch({ releaseIds, onDone }: { releaseIds: string[]; onDone?: () => void }) {
  const [tracks, setTracks] = React.useState<AudioTargetTrack[] | null>(null);
  const [files, setFiles] = React.useState<Picked[]>([]);
  const [byTrack, setByTrack] = React.useState<Record<string, string>>({});
  const [states, setStates] = React.useState<Record<string, UploadState>>({});
  const [refused, setRefused] = React.useState<string[]>([]);
  const [notNeeded, setNotNeeded] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);
  const [over, setOver] = React.useState(false);
  const [playing, setPlaying] = React.useState<string | null>(null);
  const audio = React.useRef<HTMLAudioElement | null>(null);
  const filesInput = React.useRef<HTMLInputElement>(null);
  const folderInput = React.useRef<HTMLInputElement>(null);
  const idsKey = releaseIds.join();

  React.useEffect(() => {
    let alive = true;
    fetch("/api/admin/releases/audio-tracks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ releaseIds: idsKey.split(",") }) })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as { tracks?: AudioTargetTrack[]; error?: string } | null;
        if (!response.ok || !payload?.tracks) throw new Error(payload?.error ?? "Не удалось загрузить треки.");
        if (alive) setTracks(payload.tracks);
      })
      .catch((loadError) => alive && setError(loadError instanceof Error ? loadError.message : "Не удалось загрузить треки."));
    return () => {
      alive = false;
    };
  }, [idsKey]);

  const stop = React.useCallback(() => {
    if (audio.current) {
      audio.current.pause();
      URL.revokeObjectURL(audio.current.src);
      audio.current = null;
    }
    setPlaying(null);
  }, []);
  React.useEffect(() => stop, [stop]);

  // Leaving in the middle would stop the upload.
  React.useEffect(() => {
    if (!sending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [sending]);

  const add = (found: Array<{ file: File; path: string }>) => {
    if (!tracks) return;
    setError(null);
    const bad: string[] = [];
    const good: Picked[] = [];
    for (const { file, path } of found) {
      if (file.name.startsWith(".")) continue;
      if (!/\.(wav|flac)$/iu.test(file.name)) {
        if (/\.(mp3|m4a|aac|aiff?|ogg|zip|rar|7z)$/iu.test(file.name)) bad.push(`${file.name}: нужен WAV или FLAC${/\.(zip|rar|7z)$/iu.test(file.name) ? ", архив сначала распакуйте" : ""}`);
        continue;
      }
      if (file.size > MAX_BYTES) bad.push(`${file.name}: больше 80 МБ`);
      else if (file.size === 0) bad.push(`${file.name}: пустой файл`);
      else if (![...files, ...good].some((item) => item.path === path && item.file.size === file.size)) good.push({ id: crypto.randomUUID(), path, file });
    }
    // Only the new files are laid out: what a person has already put right stays.
    const open = tracks.map((track) => ({ ...track, hasAudio: track.hasAudio || Boolean(byTrack[track.id]) || states[track.id] === "done" }));
    const match = matchAudioFiles(good, open);
    const useless = new Set(match.notNeeded);
    setByTrack((prev) => ({ ...match.byTrack, ...prev }));
    setFiles((prev) => [...prev, ...good.filter((item) => !useless.has(item.id))]);
    setNotNeeded((count) => count + useless.size);
    setRefused(bad);
  };

  const listen = (item: Picked) => {
    if (playing === item.id) return stop();
    stop();
    const player = new Audio(URL.createObjectURL(item.file));
    audio.current = player;
    player.onended = stop;
    setPlaying(item.id);
    player.play().catch(() => stop());
  };

  const give = (trackId: string, fileId: string | null) => {
    setStates(({ [trackId]: _old, ...rest }) => rest);
    setByTrack(({ [trackId]: _old, ...rest }) => (fileId ? { ...rest, [trackId]: fileId } : rest));
  };

  const ready = (tracks ?? []).filter((track) => byTrack[track.id] && states[track.id] !== "done");
  const send = async () => {
    stop();
    setSending(true);
    let failed = false;
    // One by one: the tracks of one release are saved into the same place.
    for (const track of ready) {
      const picked = files.find((item) => item.id === byTrack[track.id]);
      if (!picked) continue;
      setStates((prev) => ({ ...prev, [track.id]: "busy" }));
      try {
        const body = new FormData();
        body.append("file", picked.file);
        const response = await fetch(`/api/admin/releases/${track.releaseId}/tracks/${track.id}/audio`, { method: "POST", body });
        const payload = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (!response.ok || !payload?.ok) throw new Error(payload?.error ?? (response.status === 413 ? "Файл слишком большой для сервера." : "Не загрузился."));
        setStates((prev) => ({ ...prev, [track.id]: "done" }));
      } catch (sendError) {
        failed = true;
        setStates((prev) => ({ ...prev, [track.id]: { error: sendError instanceof Error ? sendError.message : "Не загрузился." } }));
      }
    }
    setSending(false);
    if (!failed) onDone?.();
  };

  if (!tracks) return error ? <p role="alert" className="mt-3 text-[13px] text-rose-300">{error}</p> : <p className="mt-3 flex items-center gap-2 text-[13px] text-white/55"><Loader2 className="h-4 w-4 animate-spin" /> Загружаем треки…</p>;

  const used = new Set(Object.values(byTrack));
  const unknown = files.filter((item) => !used.has(item.id));
  const free = tracks.filter((track) => !track.hasAudio && !byTrack[track.id]);
  const uploaded = tracks.filter((track) => states[track.id] === "done").length;
  const missing = tracks.filter((track) => !track.hasAudio && states[track.id] !== "done").length;
  const busy = tracks.find((track) => states[track.id] === "busy");
  const releases = [...new Map(tracks.map((track) => [track.releaseId, track])).values()];

  return (
    <div className="mt-3 rounded-xl border border-white/[0.07] bg-black/20 p-4">
      {missing === 0 && files.length === 0 ? (
        <p className="text-[13px] text-emerald-200">У всех треков есть аудио.</p>
      ) : (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            if (sending) return;
            readDropped(event.dataTransfer.items).then(add).catch(() => setError("Не удалось прочитать папку. Выберите файлы кнопкой."));
          }}
          className={cn("flex flex-wrap items-center gap-3 rounded-xl border border-dashed px-4 py-4 transition-colors", over ? "border-[#7b61ff] bg-[#7b61ff]/10" : "border-white/[0.16]")}
        >
          <button type="button" disabled={sending} onClick={() => filesInput.current?.click()} className="inline-flex h-9 items-center gap-2 rounded-xl bg-white px-3.5 text-[13px] font-semibold text-[#11131b] disabled:opacity-50">
            <Upload className="h-4 w-4" /> Выбрать файлы
          </button>
          <button type="button" disabled={sending} onClick={() => folderInput.current?.click()} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.12] px-3.5 text-[13px] text-white/80 hover:text-white disabled:opacity-50">
            <FolderOpen className="h-4 w-4" /> Выбрать папку
          </button>
          <p className="text-[13px] text-white/55">Или перетащите сюда всё, что скачали из Звонко. WAV или FLAC, до 80 МБ каждый.</p>
          <input ref={filesInput} type="file" multiple accept=".wav,.flac" className="hidden" onChange={(event) => { add([...(event.target.files ?? [])].map((file) => ({ file, path: file.name }))); event.target.value = ""; }} />
          <input ref={folderInput} type="file" multiple {...{ webkitdirectory: "" }} className="hidden" onChange={(event) => { add([...(event.target.files ?? [])].map((file) => ({ file, path: file.webkitRelativePath || file.name }))); event.target.value = ""; }} />
        </div>
      )}
      {error ? <p role="alert" className="mt-3 text-[13px] text-rose-300">{error}</p> : null}
      {notNeeded > 0 ? <p className="mt-3 text-[13px] text-white/55">Пропустили файлов: {notNeeded}. У этих треков аудио уже есть.</p> : null}
      {refused.length > 0 ? (
        <div className="mt-3 text-[13px] text-amber-200">
          {refused.slice(0, 8).map((text) => <p key={text}>{text}</p>)}
          {refused.length > 8 ? <p>И ещё {refused.length - 8}.</p> : null}
        </div>
      ) : null}

      {unknown.length > 0 ? (
        <div className="mt-4">
          <p className="text-[13px] font-medium text-amber-200">Не поняли, чьи это файлы: {unknown.length}. Укажите трек сами.</p>
          <ul className="mt-1 divide-y divide-white/[0.06]">
            {unknown.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-3 py-2 text-[13px]">
                <Listen on={playing === item.id} onClick={() => listen(item)} name={item.file.name} />
                <span className="min-w-0 flex-1 truncate text-white/80" title={item.path}>{item.file.name}</span>
                <select
                  value=""
                  disabled={sending}
                  aria-label={`Трек для файла ${item.file.name}`}
                  onChange={(event) => event.target.value && give(event.target.value, item.id)}
                  className="h-9 max-w-full rounded-xl border border-white/[0.12] bg-[#15161d] px-2 text-[13px] text-white/85"
                >
                  <option value="">Выберите трек</option>
                  {free.map((track) => (
                    <option key={track.id} value={track.id}>
                      {track.releaseTitle}: {track.index}. {track.title}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-4 max-h-[520px] space-y-4 overflow-auto">
        {releases.map((release) => (
          <div key={release.releaseId}>
            <p className="text-[13.5px] font-medium text-white">
              {release.artist} — {release.releaseTitle} <span className="font-mono text-[12px] font-normal text-white/45">{release.upc}</span>
            </p>
            <ul className="mt-1 divide-y divide-white/[0.06]">
              {tracks.filter((track) => track.releaseId === release.releaseId).map((track) => {
                const picked = files.find((item) => item.id === byTrack[track.id]);
                const state = states[track.id];
                return (
                  <li key={track.id} className="grid grid-cols-1 items-center gap-x-4 gap-y-1 py-2 text-[13px] sm:grid-cols-2">
                    <span className="min-w-0 truncate text-white/80">
                      <span className="mr-2 inline-block w-5 tabular-nums text-white/40">{track.index}</span>
                      {track.title}
                      {track.subtitle ? ` (${track.subtitle})` : ""} <span className="font-mono text-[12px] text-white/40">{track.isrc}</span>
                    </span>
                    <span className="flex min-w-0 items-center gap-3">
                      {picked ? (
                        <>
                          <Listen on={playing === picked.id} onClick={() => listen(picked)} name={picked.file.name} />
                          <span className="min-w-0 flex-1 truncate text-white/85" title={picked.path}>{picked.file.name}</span>
                          {state === "done" ? <span className="text-emerald-200">Загружен</span> : state === "busy" ? <Loader2 aria-label="Загружается" className="h-4 w-4 animate-spin text-white/60" /> : <button type="button" disabled={sending} onClick={() => give(track.id, null)} className={QUIET}>Не тот</button>}
                        </>
                      ) : (
                        <span className={track.hasAudio ? "text-emerald-200/80" : "text-white/40"}>{track.hasAudio ? "Аудио есть" : "Нет файла"}</span>
                      )}
                    </span>
                    {typeof state === "object" ? <span role="alert" className="text-rose-300 sm:col-start-2">{state.error}</span> : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      {ready.length > 0 || sending ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" disabled={sending} onClick={() => void send()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#7b61ff] px-4 text-[13.5px] font-semibold text-white hover:bg-[#8a52ff] disabled:opacity-60">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {sending ? `Загружаем: осталось ${ready.length}` : `Всё верно, загрузить ${ready.length}`}
          </button>
          <p className="text-[12.5px] text-white/50">{sending ? `Не закрывайте страницу.${busy ? ` Сейчас: ${busy.title}` : ""}` : "Проверьте, что файлы стоят у своих треков. Любой можно послушать."}</p>
        </div>
      ) : null}
      {uploaded > 0 && !sending ? (
        <p role="status" className="mt-3 text-[13px] text-emerald-200">
          Загружено: {uploaded}.{missing > 0 ? ` Без аудио осталось: ${missing}.` : " Аудио есть у всех треков."} Артист уже может их слушать.
        </p>
      ) : null}
    </div>
  );
}

function Listen({ on, onClick, name }: { on: boolean; onClick: () => void; name: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={on ? `Остановить ${name}` : `Послушать ${name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/[0.14] text-white/75 hover:text-white">
      {on ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
    </button>
  );
}

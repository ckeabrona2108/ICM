"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import {
  Copy,
  Download,
  Layers,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  Wand2,
  X
} from "lucide-react";

import type { SongLyricSection, SongView } from "@/lib/ai-song-details";
import { formatAiTokenAmount, formatTokenRub } from "@/lib/ai-studio";
import { cn } from "@/lib/utils";

/** One song in the list (or a song still being made). */
export interface SongRow {
  id: string;
  prompt: string;
  createdAt: string;
  resultUrl: string | null;
  pending: boolean;
  song?: SongView;
}

const GENERATION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function downloadHref(row: SongRow): string | undefined {
  if (!row.resultUrl) return undefined;
  if (GENERATION_ID_PATTERN.test(row.id)) return `/api/ai/generations/${row.id}/file?download=1`;
  return row.resultUrl;
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(date);
}

/** A soft gradient from the song id while the cover is missing (older songs, or a cover that failed). */
function fallbackGradient(id: string): string {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  return `linear-gradient(135deg, hsl(${hue} 70% 45%), hsl(${(hue + 60) % 360} 70% 30%))`;
}

function SongCover({ row, size, className }: { row: SongRow; size: number; className?: string }) {
  const cover = row.song?.coverUrl;
  return (
    <span
      className={cn("relative block shrink-0 overflow-hidden rounded-xl bg-white/[0.06]", className)}
      style={{ width: size, height: size, ...(cover ? {} : { backgroundImage: fallbackGradient(row.id) }) }}
    >
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cover} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : null}
    </span>
  );
}

function songTitle(row: SongRow): string {
  return row.song?.title || "Песня";
}

function useMounted(): boolean {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  return mounted;
}

/**
 * Songs like Suno: covers, titles, a player at the bottom that keeps playing, and a song card
 * with the lyrics (lit up line by line when the model gave timings), «Ремикс» and stems.
 */
export function SongList({
  items,
  onRepeat,
  onRemix,
  onSongChange,
  onBalanceChange,
  showToast
}: {
  items: SongRow[];
  onRepeat: (prompt: string) => void;
  onRemix: (row: SongRow) => void;
  onSongChange: (id: string, song: Partial<SongView>) => void;
  onBalanceChange: (balance: number) => void;
  showToast: (message: string) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [playingId, setPlayingId] = React.useState<string | null>(null);
  const [paused, setPaused] = React.useState(true);
  const [time, setTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const [openId, setOpenId] = React.useState<string | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);

  const normalized = query.trim().toLowerCase();
  const visible = normalized
    ? items.filter((item) => `${songTitle(item)} ${item.prompt} ${item.song?.style ?? ""}`.toLowerCase().includes(normalized))
    : items;
  const playable = items.filter((item) => !item.pending && item.resultUrl);
  const playing = playable.find((item) => item.id === playingId) ?? null;
  const opened = items.find((item) => item.id === openId) ?? null;

  const play = React.useCallback(
    (row: SongRow) => {
      const audio = audioRef.current;
      if (!audio || !row.resultUrl) return;
      if (playingId === row.id) {
        if (audio.paused) void audio.play().catch(() => null);
        else audio.pause();
        return;
      }
      setPlayingId(row.id);
      setTime(0);
      setDuration(0);
      audio.src = row.resultUrl;
      void audio.play().catch(() => null);
    },
    [playingId]
  );

  const step = React.useCallback(
    (direction: 1 | -1) => {
      if (playable.length === 0) return;
      const index = playable.findIndex((item) => item.id === playingId);
      const next = playable[(index + direction + playable.length) % playable.length];
      if (next) play(next);
    },
    [play, playable, playingId]
  );

  const seek = (seconds: number) => {
    const audio = audioRef.current;
    if (audio && Number.isFinite(seconds)) audio.currentTime = seconds;
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-col p-3">
      <label className="sr-only" htmlFor="ai-studio-track-search">
        Поиск по трекам
      </label>
      <input
        id="ai-studio-track-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Поиск…"
        className="h-11 w-full shrink-0 rounded-2xl bg-white/[0.04] px-4 text-[14px] text-white outline-none placeholder:text-white/35 focus:bg-white/[0.06]"
      />
      <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
        {visible.length === 0 ? (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center">
            <div className="text-[17px] font-semibold text-white/60">{normalized ? "Ничего не найдено" : "Треков пока нет"}</div>
            {!normalized ? <div className="mt-1 text-[14px] text-white/40">Создайте первый!</div> : null}
          </div>
        ) : (
          <ul className="space-y-1">
            {visible.map((item) => {
              const isCurrent = item.id === playingId;
              return (
                <li
                  key={item.id}
                  className={cn(
                    "group flex items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-white/[0.04]",
                    isCurrent && "bg-white/[0.05]"
                  )}
                >
                  {item.pending ? (
                    <span className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-[#5b45e0]/25 text-[#c9c2f5]">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => play(item)}
                      className="relative shrink-0"
                      aria-label={isCurrent && !paused ? "Пауза" : "Слушать"}
                    >
                      <SongCover row={item} size={64} />
                      <span
                        className={cn(
                          "absolute inset-0 grid place-items-center rounded-xl bg-black/35 text-white transition-opacity",
                          isCurrent ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                        )}
                      >
                        {isCurrent && !paused ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={item.pending}
                    onClick={() => setOpenId(item.id)}
                    className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left"
                  >
                    <span className="flex w-full min-w-0 items-center gap-2">
                      <span className={cn("truncate text-[15px] font-semibold", isCurrent ? "text-[#c9b8ff]" : "text-white")}>
                        {item.pending ? "Создаём песню…" : songTitle(item)}
                      </span>
                      {item.song?.durationMs ? (
                        <span className="shrink-0 text-[12px] text-white/40">{formatClock(item.song.durationMs / 1000)}</span>
                      ) : null}
                    </span>
                    <span className="w-full truncate text-[12.5px] text-white/50">
                      {item.pending
                        ? `Можно закрыть страницу${item.prompt ? ` · ${item.prompt}` : ""}`
                        : item.song?.style || item.prompt}
                    </span>
                  </button>
                  {!item.pending ? (
                    <div className="flex shrink-0 items-center gap-1">
                      {item.resultUrl ? (
                        <a
                          href={downloadHref(item)}
                          className="grid h-8 w-8 place-items-center rounded-full text-white/55 hover:bg-white/[0.08] hover:text-white"
                          aria-label="Скачать"
                          title="Скачать"
                        >
                          <Download className="h-4 w-4" />
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onRemix(item)}
                        className="grid h-8 w-8 place-items-center rounded-full text-white/55 hover:bg-white/[0.08] hover:text-white"
                        aria-label="Ремикс"
                        title="Ремикс: поправить текст и создать заново"
                      >
                        <Wand2 className="h-4 w-4" />
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
        onEnded={() => step(1)}
        className="hidden"
      />

      {playing ? (
        <div className="mt-2 flex shrink-0 items-center gap-3 rounded-2xl bg-white/[0.05] p-2.5">
          <button type="button" onClick={() => setOpenId(playing.id)} className="flex min-w-0 items-center gap-3 text-left">
            <SongCover row={playing} size={44} />
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-semibold text-white">{songTitle(playing)}</span>
              <span className="block text-[12px] text-white/45">
                {formatClock(time)} / {formatClock(duration || (playing.song?.durationMs ?? 0) / 1000)}
              </span>
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => step(-1)} className="grid h-8 w-8 place-items-center rounded-full text-white/70 hover:text-white" aria-label="Предыдущая">
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => play(playing)}
              className="grid h-10 w-10 place-items-center rounded-full bg-white text-[#111218]"
              aria-label={paused ? "Слушать" : "Пауза"}
            >
              {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            </button>
            <button type="button" onClick={() => step(1)} className="grid h-8 w-8 place-items-center rounded-full text-white/70 hover:text-white" aria-label="Следующая">
              <SkipForward className="h-4 w-4" />
            </button>
          </div>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.5}
            value={Math.min(time, duration || 0)}
            onChange={(event) => seek(Number(event.target.value))}
            aria-label="Перемотка"
            className="hidden min-w-0 flex-1 accent-[#a78bfa] sm:block"
          />
        </div>
      ) : null}

      {opened ? (
        <SongSheet
          row={opened}
          isPlaying={opened.id === playingId && !paused}
          currentMs={opened.id === playingId ? time * 1000 : null}
          onClose={() => setOpenId(null)}
          onPlay={() => play(opened)}
          onSeek={(ms) => {
            if (opened.id !== playingId) play(opened);
            window.setTimeout(() => seek(ms / 1000), opened.id === playingId ? 0 : 300);
          }}
          onRepeat={() => {
            onRepeat(opened.prompt);
            setOpenId(null);
          }}
          onRemix={() => {
            onRemix(opened);
            setOpenId(null);
          }}
          onSongChange={onSongChange}
          onBalanceChange={onBalanceChange}
          showToast={showToast}
        />
      ) : null}
    </div>
  );
}

function SongSheet({
  row,
  isPlaying,
  currentMs,
  onClose,
  onPlay,
  onSeek,
  onRepeat,
  onRemix,
  onSongChange,
  onBalanceChange,
  showToast
}: {
  row: SongRow;
  isPlaying: boolean;
  currentMs: number | null;
  onClose: () => void;
  onPlay: () => void;
  onSeek: (ms: number) => void;
  onRepeat: () => void;
  onRemix: () => void;
  onSongChange: (id: string, song: Partial<SongView>) => void;
  onBalanceChange: (balance: number) => void;
  showToast: (message: string) => void;
}) {
  const mounted = useMounted();
  const song = row.song;
  const [editing, setEditing] = React.useState(false);
  const [titleDraft, setTitleDraft] = React.useState(songTitle(row));
  const [saving, setSaving] = React.useState(false);
  const [splitting, setSplitting] = React.useState(false);
  const canEdit = GENERATION_ID_PATTERN.test(row.id);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const saveTitle = async () => {
    const title = titleDraft.trim();
    if (!title || title === songTitle(row)) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/ai/generations/${row.id}/title`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title })
      });
      const result = (await response.json().catch(() => null)) as { title?: string; error?: string } | null;
      if (!response.ok || !result?.title) throw new Error(result?.error ?? "Не удалось переименовать.");
      onSongChange(row.id, { title: result.title });
      setEditing(false);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Не удалось переименовать.");
    } finally {
      setSaving(false);
    }
  };

  const splitStems = async () => {
    setSplitting(true);
    try {
      const response = await fetch(`/api/ai/generations/${row.id}/stems`, { method: "POST" });
      const result = (await response.json().catch(() => null)) as
        | { song?: SongView | null; newBalance?: number | null; error?: string }
        | null;
      if (!response.ok || !result?.song) throw new Error(result?.error ?? "Не удалось разделить песню.");
      onSongChange(row.id, { stems: result.song.stems });
      if (typeof result.newBalance === "number") onBalanceChange(result.newBalance);
      showToast("Готово: дорожки под песней.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Не удалось разделить песню.");
    } finally {
      setSplitting(false);
    }
  };

  const copyLyrics = async () => {
    if (!song?.lyrics) return;
    await navigator.clipboard.writeText(song.lyrics).catch(() => null);
    showToast("Текст скопирован");
  };

  if (!mounted) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex justify-end bg-black/60 backdrop-blur-[3px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside className="flex h-full w-full max-w-[520px] flex-col overflow-y-auto border-l border-white/[0.08] bg-[#0f1118] p-5 sm:p-6">
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-white/[0.06] text-white/70 hover:text-white" aria-label="Закрыть">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-2 flex flex-col items-center text-center">
          <SongCover row={row} size={220} className="rounded-[22px] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]" />
          {editing ? (
            <form
              className="mt-5 flex w-full max-w-sm gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void saveTitle();
              }}
            >
              <input
                autoFocus
                value={titleDraft}
                maxLength={80}
                onChange={(event) => setTitleDraft(event.target.value)}
                className="h-10 min-w-0 flex-1 rounded-xl bg-white/[0.06] px-3 text-[15px] text-white outline-none focus:bg-white/[0.09]"
              />
              <button type="submit" disabled={saving} className="h-10 rounded-xl bg-white px-4 text-[14px] font-semibold text-[#111218]">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Сохранить"}
              </button>
            </form>
          ) : (
            <h3 className="mt-5 flex items-center gap-2 text-[24px] font-bold leading-tight text-white">
              {songTitle(row)}
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => {
                    setTitleDraft(songTitle(row));
                    setEditing(true);
                  }}
                  className="grid h-8 w-8 place-items-center rounded-full bg-white/[0.06] text-white/60 hover:text-white"
                  aria-label="Переименовать"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </h3>
          )}
          <p className="mt-1 text-[13px] text-white/45">{formatDate(row.createdAt)}</p>
          {song?.style ? <p className="mt-2 max-w-sm text-[13px] text-white/60">{song.style}</p> : null}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <button type="button" onClick={onPlay} className="grid h-12 w-12 place-items-center rounded-full bg-white text-[#111218]" aria-label={isPlaying ? "Пауза" : "Слушать"}>
              {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </button>
            {row.resultUrl ? (
              <a href={downloadHref(row)} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[13px] font-medium text-white hover:bg-white/[0.12]">
                <Download className="h-4 w-4" />
                Скачать
              </a>
            ) : null}
            <button type="button" onClick={onRemix} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[13px] font-medium text-white hover:bg-white/[0.12]">
              <Wand2 className="h-4 w-4" />
              Ремикс
            </button>
            <button type="button" onClick={onRepeat} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[13px] font-medium text-white hover:bg-white/[0.12]">
              <RefreshCw className="h-4 w-4" />
              Повторить
            </button>
          </div>
        </div>

        {canEdit ? (
          <section className="mt-7 rounded-2xl bg-white/[0.04] p-4">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-white">
              <Layers className="h-4 w-4 text-[#c9b8ff]" />
              Дорожки
            </div>
            {song && song.stems.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {song.stems.map((stem) => (
                  <li key={stem.name} className="flex items-center gap-2">
                    <span className="w-24 shrink-0 text-[13px] text-white/75">{stem.label}</span>
                    <audio controls preload="none" src={stem.url} className="h-8 min-w-0 flex-1" />
                    <a
                      href={`${stem.url}&download=1`}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/55 hover:bg-white/[0.08] hover:text-white"
                      aria-label={`Скачать: ${stem.label}`}
                    >
                      <Download className="h-4 w-4" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <p className="mt-2 text-[13px] leading-5 text-white/55">
                  Разделим песню на вокал, барабаны, бас, гитару, пианино и остальное — для своего сведения или ремикса.
                </p>
                <button
                  type="button"
                  disabled={splitting}
                  onClick={() => void splitStems()}
                  className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-[13px] font-semibold text-[#111218] disabled:opacity-70"
                >
                  {splitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
                  {splitting
                    ? "Делим, около минуты…"
                    : `Разделить на дорожки · ${formatAiTokenAmount(song?.stemsTokens ?? 0)} ток. ${formatTokenRub(song?.stemsTokens ?? 0)}`}
                </button>
              </>
            )}
          </section>
        ) : null}

        <section className="mt-6 pb-6">
          <div className="flex items-center justify-between">
            <h4 className="text-[17px] font-semibold text-white">Текст</h4>
            {song?.lyrics ? (
              <button type="button" onClick={() => void copyLyrics()} className="inline-flex items-center gap-1.5 text-[13px] text-white/55 hover:text-white">
                <Copy className="h-3.5 w-3.5" />
                Копировать
              </button>
            ) : null}
          </div>
          {song && song.sections.length > 0 ? (
            <Lyrics sections={song.sections} currentMs={currentMs} onSeek={onSeek} />
          ) : (
            <p className="mt-3 text-[14px] text-white/45">
              {song?.lyrics ? song.lyrics : "У этой песни нет текста: она без слов или создана до того, как мы начали сохранять тексты."}
            </p>
          )}
        </section>
      </aside>
    </div>,
    document.body
  );
}

/** Lyrics by section; with timings the sung line lights up and a click jumps there. */
function Lyrics({
  sections,
  currentMs,
  onSeek
}: {
  sections: SongLyricSection[];
  currentMs: number | null;
  onSeek: (ms: number) => void;
}) {
  return (
    <div className="mt-3 space-y-5">
      {sections.map((section, sectionIndex) => (
        <div key={sectionIndex}>
          {section.label ? <div className="mb-1 text-[12px] font-semibold uppercase tracking-[0.12em] text-white/35">{section.label}</div> : null}
          {section.lines.map((line, lineIndex) => {
            const active =
              currentMs != null && line.startMs != null && currentMs >= line.startMs && (line.endMs == null || currentMs < line.endMs);
            const timed = line.startMs != null;
            return (
              <button
                key={lineIndex}
                type="button"
                disabled={!timed}
                onClick={() => (line.startMs != null ? onSeek(line.startMs) : undefined)}
                className={cn(
                  "block w-full text-left text-[16px] leading-7 transition-colors",
                  active ? "font-semibold text-white" : "text-white/65",
                  timed && "hover:text-white"
                )}
              >
                {line.text}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

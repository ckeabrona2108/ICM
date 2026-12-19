"use client";

import { Pause, Play } from "lucide-react";
import Image from "next/image";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { embedHeight, isAudioFile, portfolioEmbed } from "@/lib/partner-embed";

export type ShowcaseTrack = {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  /** The «до» version of a mix: the row gets a До/После switch. */
  beforeUrl?: string;
  cover?: string;
  /** The id of the «Купить» button on the page, pressed from the bottom bar. */
  buyId?: string;
};

type PlayerState = {
  current: ShowcaseTrack | null;
  version: "before" | "after";
  playing: boolean;
  progress: number;
  toggle: (track: ShowcaseTrack, version?: "before" | "after") => void;
  seek: (fraction: number) => void;
};

const PlayerContext = createContext<PlayerState | null>(null);

const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b61ff]/70";

function timeLabel(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** One audio element for the whole showcase, so only one beat plays at a time, and a bar that stays at the bottom. */
export function ShowcasePlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [current, setCurrent] = useState<ShowcaseTrack | null>(null);
  const [version, setVersion] = useState<"before" | "after">("after");
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState({ at: 0, length: 0 });

  const toggle = useCallback((track: ShowcaseTrack, nextVersion: "before" | "after" = "after") => {
    const element = audio.current;
    if (!element) return;
    const source = nextVersion === "before" && track.beforeUrl ? track.beforeUrl : track.url;
    if (current?.id === track.id && version === nextVersion) {
      if (element.paused) void element.play().catch(() => setPlaying(false));
      else element.pause();
      return;
    }
    // Switching До/После keeps the place in the song, so the difference is heard on the same bars.
    const keep = current?.id === track.id ? element.currentTime : 0;
    element.src = source;
    element.currentTime = keep;
    setCurrent(track);
    setVersion(nextVersion);
    void element.play().catch(() => setPlaying(false));
  }, [current, version]);

  const seek = useCallback((fraction: number) => {
    const element = audio.current;
    if (element && Number.isFinite(element.duration)) element.currentTime = element.duration * fraction;
  }, []);

  const value = useMemo<PlayerState>(() => ({
    current, version, playing, progress: time.length ? time.at / time.length : 0, toggle, seek
  }), [current, version, playing, time, toggle, seek]);

  return (
    <PlayerContext.Provider value={value}>
      {children}
      <audio ref={audio} preload="none" hidden
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
        onTimeUpdate={(event) => setTime({ at: event.currentTarget.currentTime, length: event.currentTarget.duration || 0 })} />
      {current ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#0e0e18]/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
          <div className="mx-auto flex h-[72px] max-w-[1120px] items-center gap-3 px-4 sm:gap-4 sm:px-8">
            <Cover src={current.cover} className="hidden size-11 sm:block" />
            <div className="min-w-0 flex-1 sm:max-w-[220px] sm:flex-none">
              <p className="truncate text-[15px] font-semibold">{current.title}</p>
              <p className="truncate text-xs text-white/50">{version === "before" ? "До сведения · " : ""}{current.subtitle}</p>
            </div>
            <button type="button" onClick={() => toggle(current, version)} aria-label={playing ? "Пауза" : "Слушать"}
              className={`grid size-11 shrink-0 place-items-center rounded-full bg-[var(--showcase-accent)] text-white ${focus}`}>
              {playing ? <Pause aria-hidden className="size-4 fill-current" /> : <Play aria-hidden className="size-4 translate-x-px fill-current" />}
            </button>
            <span className="hidden w-10 text-right text-xs tabular-nums text-white/50 sm:block">{timeLabel(time.at)}</span>
            <input type="range" min={0} max={1000} value={Math.round(value.progress * 1000)} aria-label="Место в треке"
              onChange={(event) => seek(Number(event.target.value) / 1000)}
              className="hidden h-1 flex-1 cursor-pointer accent-[var(--showcase-accent)] sm:block" />
            <span className="hidden w-10 text-xs tabular-nums text-white/50 sm:block">{timeLabel(time.length)}</span>
            {current.buyId ? (
              <button type="button" onClick={() => document.getElementById(current.buyId ?? "")?.click()}
                className={`inline-flex h-10 shrink-0 items-center rounded-xl bg-[var(--showcase-accent)] px-4 text-sm font-semibold text-white hover:brightness-110 ${focus}`}>
                Купить<span className="hidden sm:inline">&nbsp;этот бит</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </PlayerContext.Provider>
  );
}

function Cover({ src, className }: { src?: string; className: string }) {
  return (
    <div className={`relative shrink-0 overflow-hidden rounded-[10px] bg-[linear-gradient(135deg,var(--showcase-accent),#18152b)] ${className}`}>
      {src ? <Image src={src} alt="" fill unoptimized sizes="48px" referrerPolicy="no-referrer" className="object-cover" /> : null}
    </div>
  );
}

/** Bars drawn from the track's id: the same shape on every visit, no audio analysis needed. */
function Wave({ seed, progress }: { seed: string; progress: number }) {
  const bars = useMemo(() => {
    let hash = 0;
    for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) | 0;
    return Array.from({ length: 40 }, (_, index) => Math.round(22 + Math.abs(Math.sin(hash * 0.001 + index * 0.7)) * 70));
  }, [seed]);
  return (
    <div aria-hidden className="hidden h-7 min-w-[120px] flex-1 items-center gap-px md:flex">
      {bars.map((height, index) => (
        <i key={index} style={{ height: `${height}%` }}
          className={`flex-1 rounded-sm ${index / bars.length < progress ? "bg-[#a78bfa]" : "bg-white/20"}`} />
      ))}
    </div>
  );
}

function withAutoplay(embed: string) {
  if (embed.startsWith("https://w.soundcloud.com/")) return embed + "&auto_play=true";
  if (embed.startsWith("https://www.youtube.com/embed/")) return embed + "?autoplay=1";
  return embed;
}

/**
 * A track on the showcase. A file plays in the page's player; a SoundCloud, Яндекс Музыка or YouTube link opens
 * its own player under the row, since the track stays on that platform.
 */
export function TrackRow({ track, actions, compare = false }: { track: ShowcaseTrack; actions?: ReactNode; compare?: boolean }) {
  const player = useContext(PlayerContext);
  const [open, setOpen] = useState(false);
  const [embedVersion, setEmbedVersion] = useState<"before" | "after">("after");
  const file = isAudioFile(track.url) && (!track.beforeUrl || isAudioFile(track.beforeUrl));
  const embed = file ? null : portfolioEmbed(embedVersion === "before" && track.beforeUrl ? track.beforeUrl : track.url);
  const active = file && player?.current?.id === track.id;
  const playing = file ? Boolean(active && player?.playing) : open;
  const version = file ? (active ? player?.version ?? "after" : "after") : embedVersion;

  useEffect(() => { if (!embed) setOpen(false); }, [embed]);

  function press(nextVersion: "before" | "after" = version) {
    if (file) player?.toggle(track, nextVersion);
    else if (embed) setOpen((value) => nextVersion !== embedVersion ? true : !value);
    else window.open(track.url, "_blank", "noopener,noreferrer");
    if (!file) setEmbedVersion(nextVersion);
  }

  return (
    <div className={`rounded-2xl transition ${active || open ? "bg-white/[0.05]" : "hover:bg-white/[0.03]"}`}>
      <div className="flex min-w-0 flex-wrap items-center gap-3 px-2 py-2.5 sm:flex-nowrap sm:gap-4 sm:px-3">
        <button type="button" onClick={() => press()} aria-label={playing ? `Пауза: ${track.title}` : `Слушать: ${track.title}`}
          className={`grid size-10 shrink-0 place-items-center rounded-full border transition ${playing ? "border-transparent bg-[var(--showcase-accent)]" : "border-white/20 hover:border-white/40"} ${focus}`}>
          {playing ? <Pause aria-hidden className="size-4 fill-current" /> : <Play aria-hidden className="size-4 translate-x-px fill-current" />}
        </button>
        <Cover src={track.cover} className="size-11" />
        <div className="min-w-0 flex-1 md:w-48 md:flex-none">
          <p className="truncate text-[15px] font-semibold">{track.title}</p>
          {track.subtitle ? <p className="truncate text-xs text-white/50">{track.subtitle}</p> : null}
        </div>
        {compare && track.beforeUrl ? (
          <div role="group" aria-label="Версия" className="inline-flex shrink-0 overflow-hidden rounded-[10px] border border-white/[0.12] text-xs">
            {(["before", "after"] as const).map((option) => (
              <button key={option} type="button" aria-pressed={version === option} onClick={() => press(option)}
                className={`px-2.5 py-1.5 ${version === option ? "bg-[var(--showcase-accent)] text-white" : "text-white/60 hover:text-white"} ${focus}`}>
                {option === "before" ? "До" : "После"}
              </button>
            ))}
          </div>
        ) : null}
        {/* With the До/После switch the row has no room left for the wave. */}
        {compare && track.beforeUrl ? <div className="flex-1" /> : <Wave seed={track.id} progress={active ? player?.progress ?? 0 : 0} />}
        {actions ? <div className="flex w-full shrink-0 gap-1.5 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">{actions}</div> : null}
      </div>
      {open && embed ? (
        <div className="px-2 pb-3 sm:px-3">
          <iframe key={embed} title={`Слушать «${track.title}»`} src={withAutoplay(embed)} loading="lazy"
            sandbox="allow-scripts allow-same-origin allow-presentation" referrerPolicy="strict-origin"
            allow="autoplay; encrypted-media; fullscreen" className={`${embedHeight(embed)} w-full rounded-xl border-0`} />
        </div>
      ) : null}
    </div>
  );
}

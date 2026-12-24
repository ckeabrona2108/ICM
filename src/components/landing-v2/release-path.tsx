"use client";

import * as React from "react";
import Image from "next/image";
import {
  AnimatePresence,
  cubicBezier,
  motion,
  useAnimationFrame,
  useInView,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useTransform,
  type MotionValue,
} from "framer-motion";
import { ArrowUpRight, Check, FileAudio2, Heart, Link2, Mic2, Tag, UploadCloud } from "lucide-react";

import styles from "./landing-v2.module.css";

/* ---------- Shared pieces ---------- */

/** A square cover shown whole, with a soft glow behind it. */
export function GlowCover({ src, size, className = "" }: { src: string; size: number; className?: string; slow?: boolean }) {
  return (
    <div className={`relative shrink-0 ${className}`} style={{ width: size, height: size }}>
      <div className="absolute -inset-[6%] bg-[radial-gradient(closest-side,rgba(123,97,255,0.45),transparent)]" />
      <div className="relative h-full w-full overflow-hidden rounded-[22%] border border-white/15 shadow-[0_30px_60px_-20px_rgba(0,0,0,0.85)]">
        <Image src={src} alt="" fill sizes={`${size}px`} className="object-cover" />
      </div>
    </div>
  );
}

/** Loops 0..steps-1 while the element is on screen. */
export function usePhase(ref: React.RefObject<Element | null>, steps: number, ms: number) {
  const inView = useInView(ref, { amount: 0.4 });
  const [phase, setPhase] = React.useState(0);
  React.useEffect(() => {
    if (!inView) return;
    const id = window.setInterval(() => setPhase((p) => (p + 1) % steps), ms);
    return () => window.clearInterval(id);
  }, [inView, steps, ms]);
  return phase;
}

const PLATFORM_ICON: Record<string, string> = {
  "Яндекс Музыка": "/landing/platforms/yandex-music.png",
  "VK Музыка": "/landing/platforms/vk-music.png",
  "Apple Music": "/landing/platforms/apple-music.png",
  Spotify: "/landing/platforms/spotify-icon.svg",
};

export const PLAYLISTS = [
  {
    platform: "Яндекс Музыка",
    name: "Видеошоты + тексты",
    track: "Сквозняк",
    artist: "СЕВЕРНЫЙ",
    place: "9 место",
    cover: "/landing/playlists-v2/videoshoty.webp",
  },
  { platform: "VK Музыка", name: "Громкие новинки", track: "МЯСО", artist: "AVEEVA", place: "12 место", cover: "/landing/promo/vk-music-cover.png" },
  {
    platform: "Яндекс Музыка",
    name: "Открытия недели",
    track: "Забудь",
    artist: "Эмце Вахтовик",
    place: "11 место",
    cover: "/landing/playlists-v2/abstrakt.webp",
  },
  {
    platform: "Apple Music",
    name: "Friends Mix",
    track: "Как в старые злые",
    artist: "The Paket Clan",
    place: "14 место",
    cover: "/landing/covers-v2/apple-friends-mix.webp",
  },
  { platform: "Spotify", name: "Fresh Finds Russia", track: "Пыльца", artist: "ДЫМНЫЙ", place: "18 место", cover: "/landing/covers-v2/spotify-playlist.webp" },
] as const;

/** Same look as a card in the cabinet's «Плейлисты». */
export function PlaylistCard({ item, compact = false }: { item: (typeof PLAYLISTS)[number]; compact?: boolean }) {
  return (
    <div
      className={`flex items-center rounded-[20px] border border-white/[0.08] bg-[#13141f]/95 p-3 shadow-[0_20px_50px_-25px_rgba(0,0,0,0.9)] backdrop-blur ${compact ? "gap-3 pr-4" : "gap-4 pr-5"}`}
    >
      <div className={`relative shrink-0 overflow-hidden rounded-2xl border border-white/10 ${compact ? "h-14 w-14" : "h-[72px] w-[72px]"}`}>
        <Image src={item.cover} alt="" fill sizes="72px" className="object-cover" />
      </div>
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 whitespace-nowrap text-[12px] text-white/55">
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon */}
          <img src={PLATFORM_ICON[item.platform]} alt="" className="h-3.5 w-3.5 rounded" />
          {item.platform}
          <span className="text-white/30">·</span>
          <span className="font-semibold text-white/85">{item.place}</span>
        </p>
        <p className="truncate text-[15px] font-semibold">{item.name}</p>
        <p className="truncate text-[12.5px] text-white/50">
          {item.track} — {item.artist}
        </p>
      </div>
    </div>
  );
}

/* ---------- Step 1: the release wizard fills itself in ---------- */

const WAVE = [6, 10, 7, 14, 9, 18, 12, 22, 15, 24, 17, 21, 13, 19, 10, 16, 8, 13, 6, 10, 7, 12, 9, 15, 11, 18, 8, 12];
const LYRIC = ["Текст", "песни", "синхронизирован", "по", "строкам"];

function UploadVisual() {
  const ref = React.useRef<HTMLDivElement>(null);
  const phase = usePhase(ref, 7, 1200);
  const done = (n: number) => phase >= n;

  return (
    <div ref={ref} className="relative flex h-full flex-col items-center justify-center gap-6 px-5 sm:flex-row sm:gap-12">
      <div className="relative h-[160px] w-[160px] sm:h-[180px] sm:w-[180px]">
        <AnimatePresence mode="wait">
          {done(2) ? (
            <motion.div
              key="cover"
              initial={{ opacity: 0, scale: 0.95, rotate: -4 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ type: "spring", duration: 0.5, bounce: 0.2 }}
              className="absolute inset-0"
            >
              <GlowCover src="/landing/covers-v2/svyazi-povod.webp" size={180} className="!h-full !w-full" />
            </motion.div>
          ) : (
            <motion.div
              key="slot"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 grid place-items-center rounded-[22%] border-2 border-dashed border-white/15 bg-white/[0.02] text-center text-[12px] text-white/40"
            >
              <span>
                <UploadCloud className="mx-auto mb-2 h-6 w-6 text-[#c4b5fd]" />
                Обложка
                <br />
                3000 × 3000
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="hidden w-[330px] rounded-[24px] border border-white/[0.08] bg-[#11121c]/90 p-4 shadow-[0_30px_70px_-30px_rgba(0,0,0,0.9)] backdrop-blur sm:block">
        <p className="text-[15px] font-semibold">Связи</p>
        <p className="text-[12px] text-white/45">Полумягкие, POVOD · сингл</p>

        <div className="mt-4 rounded-2xl bg-white/[0.04] p-3">
          <div className="flex items-center gap-2 text-[12px] text-white/60">
            <FileAudio2 className="h-3.5 w-3.5 text-[#c4b5fd]" />
            Трек · WAV 24 бит
            {done(1) ? <Check className="ml-auto h-3.5 w-3.5 text-emerald-300" /> : <span className="ml-auto text-white/35">загрузка…</span>}
          </div>
          <div className="mt-2.5 flex h-7 items-center gap-[3px]">
            {WAVE.map((h, i) => (
              <motion.span
                key={i}
                className="w-[5px] rounded-full"
                animate={{
                  height: done(1) ? h : Math.max(4, h * 0.35),
                  backgroundColor: done(1) || i < WAVE.length * 0.4 ? "#8b74ff" : "rgba(255,255,255,0.15)",
                }}
                transition={{ duration: 0.45, delay: i * 0.012 }}
              />
            ))}
          </div>
        </div>

        <div className="mt-2.5 rounded-2xl bg-white/[0.04] p-3">
          <div className="flex items-center gap-2 text-[12px] text-white/60">
            <Mic2 className="h-3.5 w-3.5 text-[#c4b5fd]" />
            Текст и караоке
            {done(5) ? <Check className="ml-auto h-3.5 w-3.5 text-emerald-300" /> : null}
          </div>
          <p className="mt-2 flex flex-wrap gap-x-1.5 text-[16px] font-bold">
            {LYRIC.map((word, i) => {
              const lit = (phase === 3 && i < 3) || done(4);
              return (
                <motion.span
                  key={word}
                  animate={{ color: lit ? "#ffffff" : "rgba(255,255,255,0.22)", opacity: done(3) ? 1 : 0 }}
                  transition={{ delay: lit ? (i % 3) * 0.2 : 0, duration: 0.3 }}
                >
                  {word}
                </motion.span>
              );
            })}
          </p>
        </div>

        <div className="mt-3 flex min-h-[26px] flex-wrap gap-1.5">
          {["Рэп", "25 декабря", "Авторы: 2"].map((tag, i) => (
            <motion.span
              key={tag}
              animate={{ opacity: done(6) ? 1 : 0, y: done(6) ? 0 : 6 }}
              transition={{ delay: done(6) ? i * 0.12 : 0 }}
              className="inline-flex items-center gap-1 rounded-full bg-[#7b61ff]/20 px-2.5 py-1 text-[11.5px] font-semibold text-[#d9d0ff]"
            >
              <Tag className="h-3 w-3" />
              {tag}
            </motion.span>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- Step 2: moderation ---------- */

const MOD_LYRICS = [
  "На мне сейчас дизайнер, дизайнер",
  "Детка, ты же знаешь, я скрываю тайны",
  "Между нами пропасть — это язык фактов",
  "Когда стал богатым, стал для тебя важным",
];
const MOD_CHECKS = ["Звук", "Обложка", "Метаданные", "Права"];
/* Loop timing, ms: typing → cursor moves to the button → press → scanning → result */
const MOD_TYPE = 3000;
const MOD_MOVE = 1100;
const MOD_PRESS = 380;
const MOD_SCAN = 1500;
const MOD_RESULT = 3400;
const MOD_TOTAL = MOD_TYPE + MOD_MOVE + MOD_PRESS + MOD_SCAN + MOD_RESULT;
const easeOutQuint = (x: number) => 1 - Math.pow(1 - x, 5);

/** Lyrics are typed in, «Проверить текст» is pressed and the check comes back clean. */
function LyricsCheck() {
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.4 });
  const [t, setT] = React.useState(0);

  React.useEffect(() => {
    if (!inView) return;
    const started = performance.now() - t;
    const id = window.setInterval(() => setT((performance.now() - started) % MOD_TOTAL), 40);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resume from the last moment
  }, [inView]);

  const totalChars = MOD_LYRICS.join("").length;
  const typed = Math.round(Math.min(1, t / MOD_TYPE) * totalChars);
  const pressAt = MOD_TYPE + MOD_MOVE;
  const scanAt = pressAt + MOD_PRESS;
  const pressing = t >= pressAt && t < scanAt;
  const scanning = t >= scanAt && t < scanAt + MOD_SCAN;
  const done = t >= scanAt + MOD_SCAN;
  const scanP = scanning ? (t - scanAt) / MOD_SCAN : 0;
  /* Cursor: fades in near the corner, glides to the button, clicks, then fades out */
  const moveP = easeOutQuint(Math.min(1, Math.max(0, (t - MOD_TYPE + 250) / MOD_MOVE)));
  const cursorOpacity = t < MOD_TYPE - 250 ? 0 : t < scanAt + 250 ? 1 : Math.max(0, 1 - (t - scanAt - 250) / 300);
  const cursorX = 120 * (1 - moveP);
  const cursorY = 70 * (1 - moveP);
  const cursorScale = pressing ? 0.88 : 1;

  let left = typed;
  const lines = MOD_LYRICS.map((line) => {
    const shown = line.slice(0, Math.max(0, left));
    left -= line.length;
    return shown;
  });
  const caretLine = lines.findIndex((line, i) => line.length < MOD_LYRICS[i].length);

  const status = done ? (
    <motion.span
      key="ok"
      initial={{ opacity: 0, scale: 0.96, filter: "blur(3px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
      exit={{ opacity: 0, scale: 0.96, filter: "blur(3px)" }}
      transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-emerald-400 px-4 py-1.5 text-[13px] font-bold text-emerald-950 shadow-[0_10px_30px_-8px_rgba(52,211,153,0.8)]"
    >
      <Check className="h-3.5 w-3.5" strokeWidth={3} /> Принят
    </motion.span>
  ) : (
    <motion.span
      key="wait"
      initial={{ opacity: 0, scale: 0.96, filter: "blur(3px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
      exit={{ opacity: 0, scale: 0.96, filter: "blur(3px)" }}
      transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-300/30 bg-[#2a2213]/95 px-4 py-1.5 text-[13px] font-semibold text-amber-200 backdrop-blur"
    >
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" /> На модерации
    </motion.span>
  );

  return (
    <div className="relative flex h-full flex-col items-center justify-center gap-4 md:flex-row md:gap-12">
      <div ref={ref} className="w-[330px] max-w-full sm:w-[390px]">
        <div className="relative overflow-hidden rounded-[22px] border border-white/10 bg-[#11121c]/90 p-4 shadow-[0_30px_60px_-24px_rgba(0,0,0,0.9)] backdrop-blur">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/40">Текст трека</p>
            <p className="text-[11px] tabular-nums text-white/30">
              {typed} / {totalChars}
            </p>
          </div>

          <div className="relative mt-3 min-h-[104px] rounded-xl border border-white/[0.07] bg-black/30 px-3 py-2.5 text-[13px] leading-[1.6] text-white/85">
            {lines.map((line, i) => (
              <p key={i} className="min-h-[1.6em]">
                {line}
                {i === caretLine || (caretLine === -1 && i === lines.length - 1 && !done && !scanning && !pressing) ? (
                  <span className="ml-px inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse bg-[#c4b5fd]" />
                ) : null}
              </p>
            ))}
            {scanning ? (
              <span
                className="pointer-events-none absolute inset-x-0 h-8 bg-[linear-gradient(180deg,transparent,rgba(139,108,255,0.35),transparent)]"
                style={{ top: `${scanP * 100}%`, transform: "translateY(-50%)" }}
              />
            ) : null}
          </div>

          <div className="relative mt-3 h-[38px]">
            <svg
              viewBox="0 0 24 24"
              className="pointer-events-none absolute left-[56%] top-[45%] z-20 h-6 w-6 drop-shadow-[0_6px_10px_rgba(0,0,0,0.6)]"
              style={{
                opacity: cursorOpacity,
                transform: `translate(${cursorX}px, ${cursorY}px) scale(${cursorScale})`,
                transformOrigin: "4px 3px",
                transition: "transform 120ms ease-out",
              }}
              aria-hidden
            >
              <path d="M4 3l15 7.2-6.4 1.6L10 18z" fill="#fff" stroke="#0a0b12" strokeWidth="1.4" strokeLinejoin="round" />
            </svg>
            {pressing ? (
              <span className="pointer-events-none absolute left-[56%] top-[45%] z-10 h-7 w-7 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full bg-white/40" />
            ) : null}
            <AnimatePresence mode="wait" initial={false}>
              {done ? (
                <motion.div
                  key="ok"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
                  className="flex h-full items-center gap-2.5 rounded-xl bg-emerald-400/12 px-3 text-emerald-200"
                >
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-emerald-400 text-emerald-950">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <span className="whitespace-nowrap text-[13px] font-semibold">Текст чистый</span>
                  <span className="ml-auto hidden whitespace-nowrap text-[11px] text-emerald-200/60 sm:inline">Explicit не нужен</span>
                </motion.div>
              ) : (
                <motion.div key="btn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="h-full">
                  <span
                    className={`flex h-full items-center justify-center gap-2 rounded-xl text-[13px] font-semibold transition-[transform,background-color,opacity] duration-150 ease-out ${
                      pressing ? "scale-[0.97] bg-[#6d55f0]" : scanning ? "bg-[#7b61ff]/70" : "bg-[#7b61ff]"
                    } ${t < MOD_TYPE ? "opacity-50" : "opacity-100"}`}
                  >
                    {scanning ? (
                      <>
                        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" /> Проверяем текст…
                      </>
                    ) : (
                      "Проверить текст"
                    )}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="mt-3 hidden flex-wrap justify-center gap-1.5 sm:flex">
          {MOD_CHECKS.map((label, i) => (
            <motion.span
              key={label}
              initial={{ opacity: 0, y: 8 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.3 + i * 0.1, duration: 0.45, ease: [0.23, 1, 0.32, 1] }}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11.5px] font-medium text-white/70"
            >
              <Check className="h-3 w-3 text-emerald-300" /> {label}
            </motion.span>
          ))}
        </div>
      </div>
      {/* Release status follows the check: on moderation first, accepted once the lyrics are clean */}
      <div className="relative hidden md:block">
        <GlowCover src="/landing/covers-v2/flesh.webp" size={190} slow />
        <div className="absolute -bottom-4 left-1/2 -translate-x-1/2">
          <AnimatePresence mode="wait" initial={false}>
            {status}
          </AnimatePresence>
        </div>
      </div>
      <div className="flex items-center gap-3 md:hidden">
        <span className="relative h-9 w-9 overflow-hidden rounded-lg border border-white/10">
          <Image src="/landing/covers-v2/flesh.webp" alt="" fill sizes="36px" className="object-cover" />
        </span>
        <AnimatePresence mode="wait" initial={false}>
          {status}
        </AnimatePresence>
      </div>
    </div>
  );
}

function ModerationVisual() {
  return (
    <div className="h-full px-4 sm:px-6">
      <LyricsCheck />
    </div>
  );
}

/* ---------- Step 3: delivery ---------- */

function DeliveryVisual() {
  const ring = [
    "/landing/platforms/yandex-music.png",
    "/landing/platforms/vk-music.png",
    "/landing/platforms/spotify-icon.svg",
    "/landing/platforms/apple-music.png",
    "/landing/platforms/mts-music-user.png",
    "/landing/platforms/shazam-user.png",
  ];
  return (
    <div className="relative flex h-full items-center justify-center">
      <div className={`absolute h-[300px] w-[300px] rounded-full border border-white/10 ${styles.orbit}`}>
        {ring.map((src, i) => {
          const angle = (i / ring.length) * Math.PI * 2;
          return (
            <span
              key={src}
              className="absolute left-1/2 top-1/2 h-12 w-12"
              style={{ transform: `translate(-50%, -50%) translate(${Math.round(Math.cos(angle) * 150)}px, ${Math.round(Math.sin(angle) * 150)}px)` }}
            >
              <span
                className={`block h-12 w-12 overflow-hidden rounded-2xl border border-white/15 bg-[#11121c] p-1.5 shadow-[0_0_30px_rgba(123,97,255,0.45)] ${styles.orbitCounter}`}
              >
                <Image src={src} alt="" width={36} height={36} className="h-full w-full rounded-xl object-contain" />
              </span>
            </span>
          );
        })}
      </div>
      <GlowCover src="/landing/covers-v2/luna.webp" size={150} />
    </div>
  );
}

/* ---------- Step 4: smart link + playlists ---------- */

/*
 * Liquid smart link: the release cover sits in a drop of purple liquid; playlist covers split off it on
 * liquid bridges, the link pill drips down, then everything flows back in. The liquid is one SVG layer
 * under a goo filter (blur + alpha threshold); the covers are images on top. Everything reads one
 * looping progress value, so liquid and covers can never drift apart.
 */
const LQ_LOOP = 9.5;
/* Wide: playlists to the sides. Compact (phones): taller and narrower, so it fills a narrow card */
const LQ_LAYOUTS = {
  wide: {
    w: 460,
    h: 380,
    cx: 230,
    cy: 152,
    pill: 178,
    sats: [
      [-152, -80],
      [154, -84],
      [-156, 76],
      [154, 80],
    ],
  },
  compact: {
    w: 320,
    h: 430,
    cx: 160,
    cy: 176,
    pill: 220,
    sats: [
      [-104, -116],
      [106, -120],
      [-106, 104],
      [104, 108],
    ],
  },
} as const;
type LqLayout = (typeof LQ_LAYOUTS)[keyof typeof LQ_LAYOUTS];
const LQ_SATS = [
  { rot: -8, cover: "/landing/playlists-v2/nochnoj-vajb.webp", icon: "/landing/platforms/vk-music.png", d: 0 },
  { rot: 7, cover: "/landing/playlists-v2/zoloto.webp", icon: "/landing/platforms/yandex-music.png", d: 0.025 },
  { rot: 6, cover: "/landing/playlists-v2/videoshoty.webp", icon: "/landing/platforms/yandex-music.png", d: 0.045 },
  { rot: -6, cover: "/landing/playlists-v2/trep-na-maksimum.webp", icon: "/landing/platforms/vk-music.png", d: 0.065 },
];
const lqEase = cubicBezier(0.23, 1, 0.32, 1);
const lqInOut = cubicBezier(0.65, 0, 0.35, 1);

/** Out from the centre at `out`, settled at `settle`, back from `back`, home at `home`. */
function useLqTrack(p: MotionValue<number>, value: number, out: number, settle: number, back: number, home: number, from = 0) {
  return useTransform(p, [0, out, settle, back, home, 1], [from, from, value, value, from, from], { ease: [lqEase, lqEase, lqEase, lqInOut, lqEase] });
}

type LqProps = { p: MotionValue<number>; lay: LqLayout };

/** The playlist's place: its track out of the centre plus a slow sway once it is out. Liquid and cover share it. */
function useLqSat(p: MotionValue<number>, lay: LqLayout, i: number) {
  const s = LQ_SATS[i];
  const [sx, sy] = lay.sats[i];
  const out = 0.08 + s.d;
  const settle = 0.26 + s.d;
  const bx = useLqTrack(p, sx, out, settle, 0.84, 0.95);
  const by = useLqTrack(p, sy, out, settle, 0.84, 0.95);
  const rotate = useLqTrack(p, s.rot, out, settle, 0.84, 0.95);
  const phase = i * 1.7;
  /* Two full sways per loop so it wraps without a jump; scaled by how far out the playlist is */
  const x = useTransform([bx, p], ([b, t]: number[]) => b + Math.sin(t * Math.PI * 4 + phase) * 5 * (b / sx));
  const y = useTransform([by, p], ([b, t]: number[]) => b + Math.cos(t * Math.PI * 4 + phase) * 6 * (b / sy));
  return { x, y, rotate, out, settle, s };
}

function LqSatLiquid({ p, lay, i }: LqProps & { i: number }) {
  const { x, y, rotate } = useLqSat(p, lay, i);
  const nx1 = useTransform(x, (v) => v * 0.36);
  const ny1 = useTransform(y, (v) => v * 0.36);
  const nx2 = useTransform(x, (v) => v * 0.64);
  const ny2 = useTransform(y, (v) => v * 0.64);
  return (
    <>
      <motion.circle cx={0} cy={0} r={28} style={{ x: nx1, y: ny1 }} />
      <motion.circle cx={0} cy={0} r={25} style={{ x: nx2, y: ny2 }} />
      <motion.g style={{ x, y, rotate }}>
        <rect x={-52} y={-52} width={104} height={104} rx={28} />
      </motion.g>
    </>
  );
}

function LqSatCover({ p, lay, i }: LqProps & { i: number }) {
  const { x, y, rotate, out, settle, s } = useLqSat(p, lay, i);
  const opacity = useLqTrack(p, 1, out + 0.01, out + 0.09, 0.87, 0.93);
  const scale = useLqTrack(p, 1, out, settle, 0.85, 0.93, 0.8);
  const heart = useLqTrack(p, 1, 0.48 + i * 0.07, 0.53 + i * 0.07, 0.74, 0.78);
  const heartScale = useTransform(heart, [0, 1], [0.6, 1]);
  return (
    <motion.div className="absolute -left-[43px] -top-[43px] h-[86px] w-[86px]" style={{ x, y, rotate }}>
      <motion.div className="relative h-full w-full" style={{ opacity, scale }}>
        <div className="relative h-full w-full overflow-hidden rounded-[20px] shadow-[0_10px_24px_-10px_rgba(0,0,0,0.8)]">
          <Image src={s.cover} alt="" fill sizes="86px" className="object-cover" />
        </div>
        <span className="absolute -bottom-1.5 -right-1.5 grid size-7 place-items-center overflow-hidden rounded-full bg-[#11121c] p-1 ring-2 ring-[#a996ff]">
          <Image src={s.icon} alt="" width={20} height={20} className="h-full w-full rounded-full object-contain" />
        </span>
        {i < 2 ? (
          <motion.span
            className="absolute -top-3 grid size-6 place-items-center rounded-full bg-white text-[#7b61ff] shadow-[0_4px_14px_rgba(123,97,255,0.6)]"
            style={{ left: i === 0 ? -8 : 66, opacity: heart, scale: heartScale }}
          >
            <Heart className="size-3.5 fill-current" />
          </motion.span>
        ) : null}
      </motion.div>
    </motion.div>
  );
}

function LqPillCover({ p, lay }: LqProps) {
  const y = useLqTrack(p, lay.pill, 0.3, 0.42, 0.78, 0.88);
  const opacity = useLqTrack(p, 1, 0.3, 0.38, 0.76, 0.84);
  const scale = useTransform(opacity, [0, 1], [0.96, 1]);
  return (
    <motion.div className="absolute -left-[120px] -top-[25px] h-[50px] w-[240px]" style={{ y }}>
      {/* A clean pill laid over the liquid one, so the link reads evenly */}
      <motion.div
        className="flex h-full items-center justify-center gap-2 rounded-full border border-[#c4b5fd]/70 bg-[#171033] px-4 text-[14px] font-semibold text-white shadow-[inset_0_0_14px_rgba(167,139,250,0.35)]"
        style={{ opacity, scale }}
      >
        <Link2 className="size-4 shrink-0 text-[#c4b5fd]" />
        <span>icecreammusic.net/l/povod</span>
        <ArrowUpRight className="size-4 shrink-0 text-[#c4b5fd]" />
      </motion.div>
    </motion.div>
  );
}

function LiquidLink() {
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.3 });
  const reduce = useReducedMotion();
  const [fit, setFit] = React.useState<{ scale: number; compact: boolean }>({ scale: 0.7, compact: false });
  const LQ = fit.compact ? LQ_LAYOUTS.compact : LQ_LAYOUTS.wide;
  const scale = fit.scale;
  const filterId = `lq${React.useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  /* Reduced motion: hold the open state */
  const p = useMotionValue(reduce ? 0.6 : 0);
  const clock = React.useRef<number | null>(null);

  useAnimationFrame((time) => {
    if (reduce) {
      p.set(0.6);
      return;
    }
    if (!inView) {
      clock.current = null;
      return;
    }
    /* Each time the block comes into view the loop starts from the closed drop */
    if (clock.current === null) clock.current = time - p.get() * LQ_LOOP * 1000;
    p.set(((time - clock.current) / 1000 / LQ_LOOP) % 1);
  });

  /* The release cover sways too, slower and smaller than the playlists; liquid and cover share it */
  const centreX = useTransform(p, (t) => Math.sin(t * Math.PI * 4 + 0.6) * 4);
  const centreY = useTransform(p, (t) => Math.cos(t * Math.PI * 4 + 0.6) * 5);
  const centreRot = useTransform(p, (t) => Math.sin(t * Math.PI * 2 + 1.2) * 2.5);
  const wobbleX = useTransform(p, [0, 0.25, 0.5, 0.75, 1], [1, 1.05, 0.97, 1.03, 1]);
  const wobbleY = useTransform(p, [0, 0.25, 0.5, 0.75, 1], [1, 0.96, 1.04, 0.97, 1]);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const compact = el.clientWidth < 440;
      const lay = compact ? LQ_LAYOUTS.compact : LQ_LAYOUTS.wide;
      setFit({ compact, scale: Math.min(1.15, el.clientWidth / lay.w, el.clientHeight / lay.h) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={ref} className="relative h-full w-full">
      <div
        className="absolute left-1/2 top-1/2"
        style={{ width: LQ.w, height: LQ.h, marginLeft: -LQ.w / 2, marginTop: -LQ.h / 2, transform: `scale(${scale})` }}
      >
        <div className="absolute bg-[radial-gradient(closest-side,rgba(123,97,255,0.35),transparent)]" style={{ left: LQ.cx - 190, top: LQ.cy - 180, width: 380, height: 360 }} />

        <svg width={LQ.w} height={LQ.h} viewBox={`0 0 ${LQ.w} ${LQ.h}`} className="absolute inset-0 overflow-visible" aria-hidden>
          <defs>
            <filter id={filterId} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
              <feGaussianBlur in="SourceGraphic" stdDeviation="8" result="blur" />
              <feColorMatrix in="blur" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10" result="goo" />
              {/* Inner core from the same blur at a higher threshold: a soft rim without a second blur pass */}
              <feColorMatrix in="blur" values="0 0 0 0 0.078  0 0 0 0 0.055  0 0 0 0 0.188  0 0 0 9 -6" result="core" />
              <feMerge>
                <feMergeNode in="goo" />
                <feMergeNode in="core" />
              </feMerge>
            </filter>
          </defs>
          <g filter={`url(#${filterId})`} fill="#a996ff">
            <g transform={`translate(${LQ.cx} ${LQ.cy})`}>
              <motion.g style={{ x: centreX, y: centreY, rotate: centreRot, scaleX: wobbleX, scaleY: wobbleY }}>
                <rect x={-66} y={-66} width={132} height={132} rx={34} />
              </motion.g>
              {LQ_SATS.map((_, i) => (
                <LqSatLiquid key={i} p={p} lay={LQ} i={i} />
              ))}
            </g>
          </g>
        </svg>

        <div className="absolute" style={{ left: LQ.cx, top: LQ.cy }}>
          {LQ_SATS.map((s, i) => (
            <LqSatCover key={s.cover} p={p} lay={LQ} i={i} />
          ))}
          <LqPillCover p={p} lay={LQ} />
          <motion.div
            className="absolute -left-[56px] -top-[56px] h-[112px] w-[112px] overflow-hidden rounded-[26px] shadow-[0_12px_30px_-10px_rgba(0,0,0,0.8)]"
            style={{ x: centreX, y: centreY, rotate: centreRot }}
          >
            <Image src="/landing/covers-v2/svyazi-povod.webp" alt="Обложка релиза «Связи»" fill sizes="112px" className="object-cover" />
          </motion.div>
        </div>
      </div>
    </div>
  );
}

function LinkVisual() {
  return <LiquidLink />;
}

/* ---------- Step 5: advance ---------- */

/* No-break spaces: the sum never splits across lines. */
const ADVANCE_RUB = "70\u00a0000\u00a0₽";

/** One push on the phone's lock screen, iOS style: a light frosted card with a round app icon. */
function PhonePush({ title, text, icon }: { title: string; text: string; icon?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-1.5 rounded-[15px] bg-white/[0.82] px-1.5 py-1.5 shadow-[0_8px_24px_-10px_rgba(0,0,0,0.45)] backdrop-blur-xl">
      {icon ?? (
        <span className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.06)]">
          <img src="/brand/logo.png" alt="" className="h-[15px] w-[15px] object-contain" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1">
          <span className="truncate text-[9px] font-semibold tracking-[-0.01em] text-[#111]">{title}</span>
          <span className="ml-auto shrink-0 text-[7.5px] text-[#8a8a8e]">сейчас</span>
        </div>
        <p className="mt-px text-[9px] leading-snug text-[#1c1c1e]">{text}</p>
      </div>
    </div>
  );
}

/** A made-up bank's icon: a gold coin with «₽» (no real bank's mark). */
function BankIcon() {
  return (
    <span className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-[radial-gradient(circle_at_35%_30%,#ffe9a3,#f5c542_55%,#d99a1e)] shadow-[0_0_0_1px_rgba(0,0,0,0.06),inset_0_-1px_2px_rgba(120,70,0,0.35)]">
      <span className="grid h-[15px] w-[15px] place-items-center rounded-full border border-[#a8710f]/40 text-[9px] font-bold leading-none text-[#7a4b00]">₽</span>
    </span>
  );
}

/**
 * A phone lock screen: our push «Аванс одобрен», then «Пополнение на 70 000 ₽» like a bank's push,
 * and the sum takes the clock's place. Loops while on screen; a still frame when motion is reduced.
 */
function AdvanceVisual() {
  const ref = React.useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const looped = usePhase(ref, 6, 1400);
  const phase = reduce ? 3 : looped;
  // iOS-like: soft ease-out, no bounce; a new push drops in from above the old one, which glides down.
  const ease = [0.22, 1, 0.36, 1] as const;
  const glide = { duration: 0.7, ease };

  return (
    <div ref={ref} className="relative flex h-full items-center justify-center">
      <div className="absolute h-[320px] w-[320px] rounded-full bg-[radial-gradient(closest-side,rgba(123,97,255,0.3),transparent)]" />
      <div className="relative h-[364px] w-[178px] rounded-[34px] border border-white/15 bg-[#07080d] p-[6px] shadow-[0_40px_80px_-30px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.04)_inset] sm:h-[388px] sm:w-[190px] sm:rounded-[36px]">
        <div className="relative h-full w-full overflow-hidden rounded-[28px] bg-[#3b3f6b] sm:rounded-[30px]">
          {/* A soft lock-screen wallpaper in the brand colours. */}
          <div className="absolute inset-0 bg-[radial-gradient(90%_60%_at_15%_20%,#ff9a5a_0%,transparent_60%),radial-gradient(90%_70%_at_90%_45%,#5b8cff_0%,transparent_65%),radial-gradient(80%_60%_at_30%_95%,#7b61ff_0%,transparent_70%)] opacity-90" />
          <div className="absolute inset-0 bg-black/10" />
          <div className="absolute left-1/2 top-2 h-[16px] w-[58px] -translate-x-1/2 rounded-full bg-black" />
          {/* The clock gives way to the sum once the money is in. */}
          <div className="relative h-[110px] pt-10 text-center sm:h-[118px] sm:pt-11">
            <AnimatePresence initial={false} mode="popLayout">
              {phase >= 3 ? (
                <motion.div key="sum" initial={{ opacity: 0, y: 6, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, filter: "blur(4px)" }} transition={{ duration: 0.8, ease }}>
                  <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-white/80">Пришло на карту</p>
                  <p className="mt-1 text-[26px] font-bold leading-none tracking-[-0.02em] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.35)]">+{ADVANCE_RUB}</p>
                </motion.div>
              ) : (
                <motion.div key="clock" initial={{ opacity: 0, filter: "blur(6px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} exit={{ opacity: 0, y: -6, filter: "blur(6px)" }} transition={{ duration: 0.6, ease }}>
                  <p className="text-[10px] font-semibold text-white/85">четверг, 24 декабря</p>
                  <p className="text-[42px] font-semibold leading-none tracking-[-0.03em] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.25)]">15:08</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <div className="absolute inset-x-1.5 top-[122px] sm:top-[132px]">
            {/* Each push has its own fixed place: ICECREAMMUSIC on top, the bank below it.
                A new push never moves the one already shown. */}
            <AnimatePresence initial={false}>
              {phase >= 1 ? (
                <motion.div
                  key="icm"
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.45, ease } }}
                  transition={glide}
                >
                  <PhonePush title="ICECREAMMUSIC" text={`Аванс одобрен: переводим ${ADVANCE_RUB} на вашу карту.`} />
                </motion.div>
              ) : null}
            </AnimatePresence>
            <AnimatePresence initial={false}>
              {phase >= 2 ? (
                <motion.div
                  key="bank"
                  className="absolute inset-x-0 top-full mt-1.5"
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.45, ease } }}
                  transition={glide}
                >
                  <PhonePush title="Ваш банк" icon={<BankIcon />} text={`Пополнение на ${ADVANCE_RUB}, счёт RUB. ICECREAMMUSIC.`} />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
          <div className="absolute bottom-1.5 left-1/2 h-1 w-[64px] -translate-x-1/2 rounded-full bg-white/70" />
        </div>
      </div>
    </div>
  );
}

const STEPS = [
  {
    title: "Загрузите трек",
    text: "Мастер релиза проведёт по шагам: WAV, обложка, авторы, текст и дата выхода. Обложку и метаданные проверим ещё до отправки.",
    Visual: UploadVisual,
  },
  {
    title: "Модерация",
    text: "Модераторы проверяют звук, обложку и права, а текст можно проверить заранее одной кнопкой. Релиз нужно отправить минимум за 2 рабочих дня до выхода, а если нужны правки — в кабинете будет видно, что исправить.",
    Visual: ModerationVisual,
  },
  {
    title: "150+ площадок в один день",
    text: "В день премьеры релиз выходит в Яндекс Музыке, VK Музыке, Звуке, Spotify, Apple Music, TikTok, МТС Музыке и ещё на сотне витрин.",
    Visual: DeliveryVisual,
  },
  {
    title: "Смарт-ссылка и плейлисты",
    text: "Смарт-ссылка со всеми площадками создаётся сама. Подайте заявку на промо за 13 дней до выхода — попадания в плейлисты появятся в кабинете.",
    Visual: LinkVisual,
  },
  {
    title: "Аванс на релиз",
    text: "Нужны деньги на бит, клип или продвижение, а отчёт ещё не пришёл? Оставьте заявку в кабинете — переведём аванс на вашу карту и удержим его из следующих отчётов. Сумму подберём по вашим прослушиваниям.",
    Visual: AdvanceVisual,
  },
];

function StepCard({ step, index, progress, total }: { step: (typeof STEPS)[number]; index: number; progress: MotionValue<number>; total: number }) {
  const start = index / total;
  const scale = useTransform(progress, [start, 1], [1, 1 - (total - index) * 0.035]);
  const dim = useTransform(progress, [start, Math.min(1, start + 1 / total)], [1, index === total - 1 ? 1 : 0.55]);
  const Visual = step.Visual;

  return (
    <div className="sticky" style={{ top: `${96 + index * 26}px` }}>
      <motion.article
        style={{ scale, opacity: dim }}
        className="origin-top overflow-hidden rounded-[32px] border border-white/[0.08] bg-[linear-gradient(180deg,#14151f,#0d0e16)] p-6 shadow-[0_-20px_60px_-30px_rgba(0,0,0,0.9)] sm:p-9"
      >
        <div className="flex items-start justify-between gap-6">
          <div>
            <h3 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[38px]">{step.title}</h3>
            <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-white/58 sm:text-[17px]">{step.text}</p>
          </div>
        </div>
        <div className={`${styles.stage} mt-7 h-[380px] sm:h-[400px]`}>
          <Visual />
        </div>
      </motion.article>
    </div>
  );
}

export function ReleasePath() {
  const ref = React.useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });

  return (
    <div ref={ref} className="relative space-y-10 pb-10">
      {STEPS.map((step, i) => (
        <StepCard key={step.title} step={step} index={i} progress={scrollYProgress} total={STEPS.length} />
      ))}
    </div>
  );
}

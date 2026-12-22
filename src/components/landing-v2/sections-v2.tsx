"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, animate, motion, useInView, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  ArrowUp,
  Check,
  Globe2,
  Music2,
  Send,
  ArrowUpRight,
  Download,
  RefreshCw,
  Video,
  Wand2,
  BarChart3,
  Disc3,
  Link2,
  Megaphone,
  Palette,
  Search
} from "lucide-react";

import styles from "./landing-v2.module.css";
import { ctaClass } from "@/components/ui/cta";

/* ---------- Section heading: white first line, muted second line ---------- */

export function SectionTitle({
  first,
  second,
  text,
  align = "left",
  as: Tag = "h2",
  size = "section"
}: {
  first: string;
  second?: string;
  text?: string;
  align?: "left" | "center";
  /** h1 for the top of a page, h2 for a section. */
  as?: "h1" | "h2";
  /** hero is the top of an inner page, a bit larger than a section title. */
  size?: "section" | "hero";
}) {
  const ease = [0.23, 1, 0.32, 1] as const;
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.3 });
  const line = (content: string, i: number, muted: boolean) => (
    <span className="block overflow-hidden pb-[0.08em]">
      <motion.span
        className={`block ${muted ? "text-white/35" : ""}`}
        initial={{ y: "105%" }}
        animate={{ y: inView ? "0%" : "105%" }}
        transition={{ duration: 0.8, delay: i * 0.1, ease }}
      >
        {content}
      </motion.span>
    </span>
  );
  return (
    <div ref={ref} className={align === "center" ? "mx-auto max-w-3xl text-center" : "max-w-3xl"}>
      <Tag
        className={
          size === "hero"
            ? "text-[40px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[56px] lg:text-[68px]"
            : "text-[36px] font-bold leading-[1.02] tracking-[-0.035em] sm:text-[48px] lg:text-[60px]"
        }
      >
        {line(first, 0, false)}
        {second ? line(second, 1, true) : null}
      </Tag>
      {text ? (
        <motion.p
          initial={{ opacity: 0, y: 12 }}
          animate={inView ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
          transition={{ duration: 0.7, delay: 0.25, ease }}
          className="mt-5 text-[16px] leading-relaxed text-white/55 sm:text-[18px]"
        >
          {text}
        </motion.p>
      ) : null}
    </div>
  );
}

/* ---------- Platform marquee ---------- */

export function PlatformMarquee({ items }: { items: Array<{ name: string; node: React.ReactNode }> }) {
  const row = [...items, ...items];
  return (
    <div className={`relative overflow-hidden py-2 ${styles.fadeEdges}`}>
      <div className={styles.marquee}>
        {row.map((item, i) => (
          <div key={`${item.name}-${i}`} className="mx-3 flex shrink-0 items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-5 py-3.5">
            <span className="grid h-10 w-10 place-items-center">{item.node}</span>
            <span className="text-[17px] font-semibold text-white/75">{item.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- 3D cover flow ---------- */

const PLAYLIST_COVERS = [
  { src: "/landing/playlists-v2/ulichnyj-rep.webp", title: "Уличный рэп", ours: true },
  { src: "/landing/playlists-v2/balaklava.webp", title: "Плейлист с нашим артистом", ours: true },
  { src: "/landing/playlists-v2/videoshoty.webp", title: "Видеошоты + тексты", ours: false },
  { src: "/landing/playlists-v2/novyj-russkij-rejv.webp", title: "Новый русский рейв", ours: true },
  { src: "/landing/playlists-v2/trep-na-maksimum.webp", title: "Трэп на максимум", ours: true },
  { src: "/landing/playlists-v2/zoloto.webp", title: "Плейлист с нашим артистом", ours: true },
  { src: "/landing/playlists-v2/abstrakt.webp", title: "Редакторский плейлист", ours: false },
  { src: "/landing/playlists-v2/nochnoj-vajb.webp", title: "Ночной вайб", ours: true }
];
const TILT = ["-rotate-[2deg] translate-y-3", "rotate-[1.5deg] -translate-y-2", "-rotate-[1deg] translate-y-1", "rotate-[2deg] translate-y-4"];

/** Editorial playlist covers in an endless strip; each one floats, and lifts with a light sweep on hover without stopping the strip. */
export function CoverFlow() {
  const loop = [...PLAYLIST_COVERS, ...PLAYLIST_COVERS];
  return (
    <div className={`relative left-1/2 -my-10 w-screen -translate-x-1/2 overflow-hidden py-16 ${styles.fadeEdges}`}>
      <div className={styles.coverStrip}>
        {loop.map((item, i) => (
          <div key={`${item.src}-${i}`} className="px-3 py-4 sm:px-4" aria-hidden={i >= PLAYLIST_COVERS.length}>
            <div className={styles.coverFloat} style={{ animationDelay: `${-(i % PLAYLIST_COVERS.length) * 0.9}s` }}>
              <div
                className={`group relative h-[240px] w-[240px] overflow-hidden rounded-[28px] border border-white/10 shadow-[0_24px_50px_-24px_rgba(0,0,0,0.85)] transition-[transform,border-color] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)]:hover:-translate-y-3 [@media(hover:hover)]:hover:scale-[1.06] [@media(hover:hover)]:hover:border-white/25 sm:h-[320px] sm:w-[320px] ${
                  TILT[i % TILT.length]
                }`}
              >
                <Image
                  src={item.src}
                  alt={item.title}
                  fill
                  sizes="320px"
                  className="object-cover transition-transform duration-700 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)]:group-hover:scale-[1.08]"
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 -translate-x-full bg-[linear-gradient(105deg,transparent_35%,rgba(255,255,255,0.22)_50%,transparent_65%)] transition-transform duration-1000 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)]:group-hover:translate-x-full"
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Bento with real cabinet screenshots ---------- */

type Feature = {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  lead?: React.ReactNode;
  text: string;
  shot: string;
  className: string;
  shotClass: string;
};

const FEATURES: Feature[] = [
  {
    icon: Megaphone,
    title: "Промо и питчинг",
    lead: (
      <>
        <span className="flex flex-wrap items-center gap-x-2">
          Заявка редакторам
          <RotatingWord
            words={[
              { label: "Яндекс Музыки", icon: "/landing/platforms/yandex-music.png" },
              { label: "VK Музыки", icon: "/landing/platforms/vk-music.png" },
              { label: "Звука", icon: "/landing/platforms/zvuk-smart-link.jpg" },
              { label: "МТС Музыки", icon: "/landing/platforms/mts-music.png" }
            ]}
          />
        </span>
      </>
    ),
    text: "Отправь одобренный релиз на промо-поддержку прямо из кабинета. Для плейлистов — не позднее чем за 13 дней до выхода.",
    shot: "/landing/cabinet-crops/promo.webp",
    className: "lg:col-span-7",
    shotClass: "right-[-6%] top-[11%] w-[70%]"
  },
  {
    icon: Disc3,
    title: "Плейлисты",
    text: "Видно, в какие редакторские подборки попали твои треки и на каком месте.",
    shot: "/landing/cabinet-crops/playlists.webp",
    className: "lg:col-span-5",
    shotClass: "right-[-12%] top-[8%] w-[82%]"
  },
  {
    icon: Link2,
    title: "Smart Links",
    text: "Смарт-ссылка на каждый релиз: все площадки на одной странице, просмотры и переходы по дням.",
    shot: "/landing/cabinet-crops/smartlinks.webp",
    className: "lg:col-span-5",
    shotClass: "right-[-45%] top-[11%] w-[130%]"
  },
  {
    icon: Palette,
    title: "Оформление под себя",
    text: "Тема, фон из обложки, живые градиенты, цвет и форма кнопок — страница релиза выглядит так, как хочешь ты.",
    shot: "/landing/cabinet-crops/design.webp",
    className: "lg:col-span-7",
    shotClass: "right-[-8%] top-[11%] w-[80%]"
  },
  {
    icon: BarChart3,
    title: "Аналитика",
    text: "Прослушивания по дням, площадкам, странам и трекам. Видно, какой релиз растёт и сработало ли промо.",
    shot: "/landing/cabinet-crops/statistics.webp",
    className: "lg:col-span-12 lg:min-h-[460px]",
    shotClass: "right-[-4%] top-[9%] w-[62%]"
  }
];

function RotatingWord({ words }: { words: { label: string; icon: string }[] }) {
  const reduce = useReducedMotion();
  const [i, setI] = React.useState(0);
  React.useEffect(() => {
    if (reduce) return;
    const id = window.setInterval(() => setI((v) => (v + 1) % words.length), 2200);
    return () => window.clearInterval(id);
  }, [reduce, words.length]);
  const word = words[i];
  return (
    <span className="relative inline-flex h-[28px] min-w-[170px] items-center overflow-hidden">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={word.label}
          initial={{ y: 14, opacity: 0, filter: "blur(4px)" }}
          animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
          exit={{ y: -14, opacity: 0, filter: "blur(4px)" }}
          transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
          className="inline-flex items-center gap-2 font-semibold text-white"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon */}
          <img src={word.icon} alt="" className="h-5 w-5 shrink-0 rounded-[6px] object-cover" />
          {word.label}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function FeatureBento() {
  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {FEATURES.map((f, i) => (
        <motion.article
          key={f.title}
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.8, delay: (i % 2) * 0.1, ease: [0.23, 1, 0.32, 1] }}
          className={`${styles.feature} group relative min-h-[380px] overflow-hidden rounded-[32px] border border-white/[0.07] bg-[#0f1018] ${f.className}`}
        >
          <div className={`pointer-events-none absolute ${f.shotClass}`}>
            <Image
              src={f.shot}
              alt={`${f.title} в кабинете ICECREAMMUSIC`}
              width={1400}
              height={700}
              sizes="(min-width: 1024px) 760px, 100vw"
              className={`${styles.shot} h-auto w-full rounded-[18px] border border-white/10 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]`}
            />
          </div>
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,#0f1018_0%,rgba(15,16,24,0.85)_30%,transparent_62%),linear-gradient(0deg,#0f1018_4%,rgba(15,16,24,0.6)_30%,transparent_60%)]" />
          <div className="relative flex h-full flex-col justify-end p-7 sm:p-8">
            <span className="mb-auto grid h-12 w-12 place-items-center rounded-2xl border border-white/10 bg-white/[0.06] text-[#c4b5fd] backdrop-blur">
              <f.icon className="h-5 w-5" />
            </span>
            <h3 className="mt-16 text-[24px] font-bold tracking-[-0.02em] sm:text-[28px]">{f.title}</h3>
            {f.lead ? <p className="mt-2 text-[16px] text-white/70">{f.lead}</p> : null}
            <p className="mt-2 max-w-md text-[15px] leading-relaxed text-white/55">{f.text}</p>
          </div>
        </motion.article>
      ))}
    </div>
  );
}

/* ---------- Tools grid ---------- */

const KARAOKE = [
  "Москва",
  "Как же мне влюбить тебя в себя?",
  "У нас годовщина в середине ноября",
  "То как ты сияешь — никогда так не сияла"
];
const LINE_MS = 3200;

/** A karaoke line that fills word by word in time, like the synced lyrics in a player. */
export function KaraokeVisual() {
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.3 });
  const reduce = useReducedMotion();
  const [t, setT] = React.useState(0);

  React.useEffect(() => {
    if (!inView || reduce) return;
    let frame = 0;
    const started = performance.now() - t;
    const tick = (now: number) => {
      setT((now - started) % (LINE_MS * KARAOKE.length));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resume from the last moment
  }, [inView, reduce]);

  const active = Math.floor(t / LINE_MS);
  const inLine = (t % LINE_MS) / LINE_MS;
  const total = LINE_MS * KARAOKE.length;
  const sec = Math.floor(t / 1000) + 41;

  return (
    <div ref={ref} className="relative h-[250px] px-4 py-4">
      <div className="relative z-10 flex items-center gap-3 rounded-2xl bg-white/[0.05] px-3 py-2.5 backdrop-blur">
        <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg">
          <Image src="/wizard/synced-lyrics-demo-cover.jpg" alt="" fill sizes="36px" className="object-cover" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold">Влюбить тебя · ФЕНИКС</p>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gradient-to-r from-[#7b61ff] to-[#52d0ff]" style={{ width: `${(t / total) * 100}%` }} />
          </div>
        </div>
        <span className="text-[11px] tabular-nums text-white/45">
          0:{String(sec).padStart(2, "0")}
        </span>
      </div>

      <div className="absolute inset-x-0 bottom-0 top-[64px] overflow-hidden [mask-image:linear-gradient(180deg,transparent,black_25%,black_75%,transparent)]">
        <div
          className="px-6 text-center transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: `translateY(${65 - active * 56}px)` }}
        >
          {KARAOKE.map((line, li) => {
            const words = line.split(" ");
            return (
              <p
                key={line}
                className={`flex h-[56px] flex-wrap content-center items-center justify-center gap-x-[0.28em] leading-[1.25] text-[15px] font-semibold tracking-[-0.01em] transition-all duration-500 sm:text-[18px] ${li === active ? "scale-100 opacity-100" : "scale-[0.92] opacity-35"}`}
              >
                {words.map((word, wi) => {
                  const from = 0.06 + (wi / words.length) * 0.82;
                  const to = 0.06 + ((wi + 1) / words.length) * 0.82;
                  const p = li < active ? 1 : li > active ? 0 : Math.min(1, Math.max(0, (inLine - from) / (to - from)));
                  return (
                    <span
                      key={wi}
                      className="bg-clip-text text-transparent"
                      style={{ backgroundImage: `linear-gradient(90deg,#fff ${p * 100}%,rgba(255,255,255,0.28) ${p * 100}%)` }}
                    >
                      {word}
                    </span>
                  );
                })}
              </p>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Plays muted loops only while on screen. */
function LoopVideo({ src, poster, className }: { src: string; poster: string; className?: string }) {
  const ref = React.useRef<HTMLVideoElement>(null);
  const inView = useInView(ref, { amount: 0.2 });
  React.useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (inView) void video.play().catch(() => {});
    else video.pause();
  }, [inView]);
  return <video ref={ref} src={src} poster={poster} muted loop playsInline preload="none" className={className} />;
}


const FIND_ARTIST = "POVOD, Полумягкие";
const FIND_ROWS = [
  { name: "Яндекс Музыка", icon: "/landing/platforms/yandex-music.png", found: "4 релиза" },
  { name: "VK Музыка", icon: "/landing/platforms/vk-music.png", found: "4 релиза" },
  { name: "Звук", icon: "/landing/platforms/zvuk-smart-link.jpg", found: "3 релиза" },
  { name: "Spotify", icon: "/landing/platforms/spotify-icon.svg", found: "2 релиза" }
];

/** Types an artist name, then the platforms report in one by one. */
function FindVisual() {
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.4 });
  const [tick, setTick] = React.useState(0);
  const typedLen = Math.min(FIND_ARTIST.length, tick);
  const afterTyping = tick - FIND_ARTIST.length; // 0.. rows report every 4 ticks
  React.useEffect(() => {
    if (!inView) return;
    const total = FIND_ARTIST.length + FIND_ROWS.length * 4 + 14;
    const id = window.setInterval(() => setTick((t) => (t + 1) % total), 110);
    return () => window.clearInterval(id);
  }, [inView]);

  return (
    <div ref={ref} className="flex h-[250px] flex-col justify-center gap-2 px-4">
      <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2.5 text-[13.5px]">
        <Search className="h-4 w-4 text-white/45" />
        {typedLen > 0 ? (
          <span className={afterTyping < 0 ? styles.caret : ""}>{FIND_ARTIST.slice(0, typedLen)}</span>
        ) : (
          <span className="text-white/35">Имя артиста</span>
        )}
        {afterTyping >= 0 ? (
          <span className="ml-auto rounded-md bg-[#7b61ff]/25 px-2 py-0.5 text-[11px] font-semibold text-[#d9d0ff]">Ищем на площадках</span>
        ) : null}
      </div>
      {FIND_ROWS.map((row, i) => {
        const state = afterTyping < i * 4 ? "wait" : afterTyping < i * 4 + 4 ? "search" : "found";
        return (
          <div key={row.name} className="flex items-center gap-2.5 rounded-xl bg-white/[0.03] px-3 py-2 text-[13px]">
            {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon */}
            <img src={row.icon} alt="" className="h-5 w-5 rounded-md" />
            <span className="truncate font-semibold">{row.name}</span>
            <span className="ml-auto shrink-0 whitespace-nowrap">
              {state === "wait" ? (
                <span className="text-white/25">—</span>
              ) : state === "search" ? (
                <span className="inline-flex items-center gap-1.5 text-white/50">
                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/20 border-t-[#c4b5fd]" /> ищем…
                </span>
              ) : (
                <motion.span initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} className="font-semibold text-emerald-300">
                  {row.found} ✓
                </motion.span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function VideoVisual() {
  return (
    <div className="relative flex h-[250px] items-center justify-center gap-5">
      <div className="relative h-[120px] w-[120px] shrink-0 overflow-hidden rounded-[22px] border border-white/15 opacity-80">
        <Image src="/landing/snippets/outsider-cover.webp" alt="" fill sizes="120px" className="object-cover" />
      </div>
      <ArrowUpRight className="h-5 w-5 rotate-45 text-[#c4b5fd]" />
      <div className="relative h-[210px] w-[118px] shrink-0 overflow-hidden rounded-[20px] border border-white/15 bg-black shadow-[0_24px_50px_-20px_rgba(123,97,255,0.7)]">
        <LoopVideo src="/landing/snippets/outsider.mp4" poster="/landing/snippets/outsider-poster.webp" className="h-full w-full object-cover" />
      </div>
    </div>
  );
}

const TOOLS = [
  { title: "Караоке-тексты (TTML)", text: "Текст с таймкодами, чтобы слушатели подпевали в такт прямо в плеере площадки.", Visual: KaraokeVisual },
  { title: "«Найти мои релизы»", text: "Сами найдём твои треки на площадках и соберём ссылки.", Visual: FindVisual },
  { title: "Видео-сниппеты", text: "Обложка оживает в вертикальное видео для TikTok, Shorts и VK Клипов.", Visual: VideoVisual }
];

export function ToolsGrid() {
  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {TOOLS.map((tool, i) => (
        <motion.article
          key={tool.title}
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.6, delay: i * 0.08, ease: [0.23, 1, 0.32, 1] }}
          className="relative overflow-hidden rounded-[32px] border border-white/[0.07] bg-[#0f1018] p-7"
        >
          <h3 className="text-[22px] font-bold tracking-[-0.02em]">{tool.title}</h3>
          <p className="mt-2 max-w-md text-[14.5px] leading-relaxed text-white/55">{tool.text}</p>
          <div className={`${styles.stage} mt-6`}>
            <tool.Visual />
          </div>
        </motion.article>
      ))}
    </div>
  );
}

/* ---------- AI studio: the cabinet's chat, playing by itself ---------- */

const AI_RUNS = [
  { prompt: "Неоновый переулок ночью, артист в капюшоне, кислотные вывески", cover: "/landing/ai-gallery/ai-cover-5.webp" },
  { prompt: "3D-персонаж в жёлтом худи с цепью, яркий жёлтый фон", cover: "/landing/ai-gallery/ai-cover-8.webp" },
  { prompt: "Красная луна над крышами, граффити, кинематографично", cover: "/landing/ai-gallery/ai-cover-2.webp" }
];
const AI_TABS = ["Чат", "Обложки и арт", "Видео", "Музыка"];

function AiChat() {
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.35 });
  const [run, setRun] = React.useState(0);
  // typing → sent → drawing → done
  const [stage, setStage] = React.useState<"typing" | "drawing" | "done">("typing");
  const [typed, setTyped] = React.useState(0);
  const [ranOnce, setRanOnce] = React.useState(false);
  const prompt = AI_RUNS[run].prompt;
  // While the next prompt is typed, the feed keeps the previous result.
  const feedRun = stage === "typing" ? (run + AI_RUNS.length - 1) % AI_RUNS.length : run;
  const feedStage = stage === "typing" ? "done" : stage;
  const showFeed = stage !== "typing" || ranOnce;

  React.useEffect(() => {
    if (!inView) return;
    let id: number;
    if (stage === "typing") {
      id = typed < prompt.length ? window.setTimeout(() => setTyped((n) => n + 1), 34) : window.setTimeout(() => setStage("drawing"), 500);
    } else if (stage === "drawing") {
      id = window.setTimeout(() => setStage("done"), 1800);
    } else {
      id = window.setTimeout(() => {
        setRanOnce(true);
        setRun((r) => (r + 1) % AI_RUNS.length);
        setTyped(0);
        setStage("typing");
      }, 3600);
    }
    return () => window.clearTimeout(id);
  }, [inView, stage, typed, prompt.length]);

  return (
    <div ref={ref} className="overflow-hidden rounded-[28px] border border-white/10 bg-[#0e0f18] shadow-[0_40px_100px_-40px_rgba(123,97,255,0.7)]">
      <div className="flex items-center gap-3 border-b border-white/[0.06] px-5 py-4">
        <div className="mr-auto">
          <p className="text-[17px] font-bold">AI Студия</p>
          <p className="text-[11.5px] text-white/45">Обложки, клипы и музыка для релиза</p>
        </div>
        <div className="hidden gap-1 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-1 sm:flex">
          {AI_TABS.map((tab) => (
            <span key={tab} className={`rounded-xl px-3 py-1.5 text-[12px] font-semibold ${tab === "Обложки и арт" ? "bg-[#7b61ff] text-white" : "text-white/55"}`}>
              {tab}
            </span>
          ))}
        </div>
      </div>

      <div className="relative h-[380px] px-5 pt-5">
        <AnimatePresence mode="popLayout">
          {showFeed ? (
            <motion.div
              key={`q-${feedRun}`}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-white/[0.08] px-4 py-2.5 text-[13.5px] font-semibold"
            >
              Обложка: {AI_RUNS[feedRun].prompt}
            </motion.div>
          ) : null}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {showFeed ? (
            <motion.div key={`a-${feedRun}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-4">
              <div className="relative h-[210px] w-[210px] overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]">
                {feedStage === "drawing" ? (
                  <div className="absolute inset-0 grid place-items-center">
                    <div className="absolute inset-0 animate-pulse bg-[linear-gradient(110deg,transparent_30%,rgba(196,181,253,0.18)_50%,transparent_70%)]" />
                    <span className="relative flex items-center gap-2 text-[12.5px] text-white/60">
                      <Image src="/brand/logo.png" alt="" width={22} height={22} className="h-[22px] w-[22px] animate-spin object-contain [animation-duration:2.4s]" /> Рисую обложку…
                    </span>
                  </div>
                ) : (
                  <motion.div initial={{ filter: "blur(18px)", scale: 1.08 }} animate={{ filter: "blur(0px)", scale: 1 }} transition={{ duration: 0.9 }} className="absolute inset-0">
                    <Image src={AI_RUNS[feedRun].cover} alt="" fill sizes="210px" className="object-cover" />
                  </motion.div>
                )}
              </div>
              <motion.div
                animate={{ opacity: feedStage === "done" ? 1 : 0, y: feedStage === "done" ? 0 : 6 }}
                transition={{ delay: feedStage === "done" ? 0.5 : 0 }}
                className="mt-3 flex flex-wrap items-center gap-1.5 text-[11.5px]"
              >
                <span className="mr-1 text-white/45">Изображение · только что</span>
                {[
                  { icon: Download, label: "Скачать" },
                  { icon: RefreshCw, label: "Повторить" },
                  { icon: Wand2, label: "Изменить" },
                  { icon: Video, label: "Оживить" }
                ].map((a) => (
                  <span key={a.label} className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 font-semibold text-white/80">
                    <a.icon className="h-3 w-3" /> {a.label}
                  </span>
                ))}
              </motion.div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      <div className="px-5 pb-5">
        <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.04] py-2 pl-4 pr-2">
          <p className="min-w-0 flex-1 truncate text-[13.5px]">
            {stage === "typing" && typed > 0 ? (
              <span className={styles.caret}>{prompt.slice(0, typed)}</span>
            ) : (
              <span className="text-white/35">Опишите визуал, обложку или промо-арт…</span>
            )}
          </p>
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl transition ${stage === "typing" && typed > 0 ? "bg-[#7b61ff]" : "bg-white/10"}`}>
            <ArrowUp className="h-4 w-4" />
          </span>
        </div>
      </div>
    </div>
  );
}

export function AiSection() {
  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center">
      <div>
        <h2 className="text-[40px] font-bold leading-[1.02] tracking-[-0.035em] sm:text-[54px] lg:text-[64px]">
          Обложка за минуту
          <span className="block bg-gradient-to-r from-[#c4b5fd] to-[#52d0ff] bg-clip-text text-transparent">по одной фразе</span>
        </h2>
        <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-white/55">
          Опиши, что хочешь увидеть, — AI-студия нарисует обложку, оживит её в видео и подготовит промо-арт. Всё сразу в кабинете рядом с релизом.
        </p>
        <Link href="/register" className="mt-7 inline-flex items-center gap-2 text-[15px] font-semibold text-[#c4b5fd] hover:text-white">
          Попробовать AI-студию <ArrowUpRight className="h-4 w-4" />
        </Link>
      </div>
      <div className="relative">
        <div className="absolute -inset-[130px] -z-10 bg-[radial-gradient(closest-side,rgba(123,97,255,0.2),transparent)]" />
        <AiChat />
      </div>
    </div>
  );
}

/* ---------- Cursor spotlight for cards ---------- */

export function Spotlight({ className = "", children, href }: { className?: string; children: React.ReactNode; href?: string }) {
  const onMove = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType !== "mouse") return;
    const box = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--sx", `${event.clientX - box.left}px`);
    event.currentTarget.style.setProperty("--sy", `${event.clientY - box.top}px`);
  };
  const glow = (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300 group-hover:opacity-100"
      style={{ background: "radial-gradient(360px circle at var(--sx, 50%) var(--sy, 50%), rgba(123,97,255,0.16), transparent 60%)" }}
    />
  );
  if (href) {
    return (
      <Link href={href} onPointerMove={onMove} className={`group relative overflow-hidden ${className}`}>
        {glow}
        {children}
      </Link>
    );
  }
  return (
    <div onPointerMove={onMove} className={`group relative overflow-hidden ${className}`}>
      {glow}
      {children}
    </div>
  );
}

/* ---------- Numbers that count up once on screen ---------- */

export function CountUp({ to, suffix = "" }: { to: number; suffix?: string }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduce = useReducedMotion();
  const [value, setValue] = React.useState(reduce ? to : 0);
  React.useEffect(() => {
    if (!inView || reduce) return;
    const controls = animate(0, to, { duration: 1.4, ease: [0.23, 1, 0.32, 1], onUpdate: (v) => setValue(Math.round(v)) });
    return () => controls.stop();
  }, [inView, reduce, to]);
  return (
    <span ref={ref} className="tabular-nums">
      {value.toLocaleString("ru-RU")}
      {suffix}
    </span>
  );
}

export function StatTiles() {
  const stats = [
    { node: <CountUp to={150} suffix="+" />, label: "площадок по всему миру" },
    { node: <CountUp to={1500} suffix="+" />, label: "выпущенных релизов" },
    { node: <span className="tabular-nums">7/7</span>, label: "поддержка живых людей" }
  ];
  return (
    <div className="grid gap-5 sm:grid-cols-3">
      {stats.map((s, i) => (
        <motion.div
          key={s.label}
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.5 }}
          transition={{ duration: 0.6, delay: i * 0.1, ease: [0.23, 1, 0.32, 1] }}
        >
          <Spotlight className="rounded-[32px] border border-white/[0.07] bg-gradient-to-br from-[#7b61ff]/18 to-transparent p-7">
            <p className="relative text-[52px] font-bold tracking-[-0.04em]">{s.node}</p>
            <p className="relative text-[15px] text-white/55">{s.label}</p>
          </Spotlight>
        </motion.div>
      ))}
    </div>
  );
}

/* ---------- Partners: a live label cabinet ---------- */

const LABEL_ADDRESS = "northline.icecreammusic.net";
const LABEL_ARTISTS = [
  { name: "Между этажей", cover: "/landing/covers-v2/parking.webp", streams: 48210, status: "На площадках" },
  { name: "Aerophobic", cover: "/landing/covers-v2/aerophobic.webp", streams: 31540, status: "На площадках" },
  { name: "bounds", cover: "/landing/covers-v2/bounds.webp", streams: 12980, status: "На модерации" }
];
const LABEL_EVENTS = [
  { icon: Send, title: "Новая заявка на сведение", text: "Клиент оставил контакт в Telegram" },
  { icon: Music2, title: "Бит «Midnight» продан", text: "Лицензия и PDF отправлены покупателю" },
  { icon: Check, title: "Релиз «Холодный город» принят", text: "Выйдет 25 декабря на 150+ площадках" }
];
const LISTENS = [22, 26, 24, 29, 27, 31, 36, 33, 30, 34, 38, 42, 39, 37, 41, 47, 52, 48, 45, 50, 55, 53, 58, 64, 60, 66, 71, 68, 76, 84];

/** Smooth daily listens line with a glow, drawn in when it comes on screen. */
function ListensChart() {
  const w = 300;
  const h = 70;
  const max = Math.max(...LISTENS);
  const pts = LISTENS.map((v, i) => [(i / (LISTENS.length - 1)) * w, h - 6 - (v / max) * (h - 14)] as const);
  let line = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    line += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  const area = `${line} L${w},${h} L0,${h} Z`;
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="mt-2 h-auto w-full overflow-visible" aria-hidden>
      <defs>
        <linearGradient id="listensFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8b6cff" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#8b6cff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="listensLine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#7b61ff" />
          <stop offset="100%" stopColor="#52d0ff" />
        </linearGradient>
      </defs>
      <motion.path
        d={area}
        fill="url(#listensFill)"
        initial={{ opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.8, delay: 0.6 }}
      />
      <motion.path
        d={line}
        fill="none"
        stroke="url(#listensLine)"
        strokeWidth="2.5"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        style={{ filter: "drop-shadow(0 0 6px rgba(139,108,255,0.8))" }}
        initial={{ pathLength: 0 }}
        whileInView={{ pathLength: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 1.4, delay: 0.3, ease: [0.23, 1, 0.32, 1] }}
      />
      <motion.circle
        cx={last[0]}
        cy={last[1]}
        r="3.5"
        fill="#52d0ff"
        style={{ filter: "drop-shadow(0 0 6px #52d0ff)" }}
        initial={{ opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.3, delay: 1.6 }}
      />
    </svg>
  );
}

function LabelCabinet() {
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.35 });
  const [typed, setTyped] = React.useState(0);
  const [event, setEvent] = React.useState(0);

  React.useEffect(() => {
    if (!inView || typed >= LABEL_ADDRESS.length) return;
    const id = window.setTimeout(() => setTyped((n) => n + 1), 45);
    return () => window.clearTimeout(id);
  }, [inView, typed]);
  React.useEffect(() => {
    if (!inView) return;
    const id = window.setInterval(() => setEvent((e) => (e + 1) % LABEL_EVENTS.length), 3200);
    return () => window.clearInterval(id);
  }, [inView]);

  const current = LABEL_EVENTS[event];

  return (
    <div ref={ref} className="relative">
      <div className="absolute -inset-[122px] -z-10 bg-[radial-gradient(closest-side,rgba(123,97,255,0.18),transparent)]" />
      <div className="overflow-hidden rounded-[28px] border border-white/10 bg-[#0e0f18] shadow-[0_40px_100px_-40px_rgba(0,0,0,0.9)]">
        <div className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3">
          <div className="flex gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
            <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
            <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-white/[0.05] px-3 py-1.5 text-[13.5px] text-white/60">
            <Globe2 className="h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
            <span className={`truncate ${typed < LABEL_ADDRESS.length ? styles.caret : ""}`}>{LABEL_ADDRESS.slice(0, typed)}</span>
          </div>
        </div>

        <div className="p-3 sm:p-4">
          {/* Banner with the label's own photo, like the cabinet background */}
          <div className="relative overflow-hidden rounded-[20px]">
            <Image src="/landing/covers-v2/parking.webp" alt="" fill sizes="560px" className="scale-110 object-cover blur-[2px]" />
            <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(10,11,18,0.92)_10%,rgba(10,11,18,0.55)_60%,rgba(123,97,255,0.25))]" />
            <div className="relative p-3.5 sm:p-5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-2.5 py-1 text-[12.5px] font-semibold text-emerald-300 backdrop-blur">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
                </span>
                Витрина работает
              </span>
              <div className="mt-3 flex items-center gap-2.5 sm:gap-3.5">
                <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-2xl bg-white sm:h-14 sm:w-14 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.8)]">
                  <Image src="/landing/covers-v2/northline-logo.webp" alt="" fill sizes="56px" className="object-contain p-1" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13.5px] text-white/60">Добро пожаловать</p>
                  <p className="truncate text-[16px] font-bold leading-tight tracking-[-0.03em] sm:text-[28px]">NORTHLINE STUDIO</p>
                </div>
              </div>
              <div className="mt-3.5 flex flex-wrap gap-1.5">
                {["Студия звукозаписи", "Сведение и мастеринг", "Биты"].map((chip) => (
                  <span key={chip} className="rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-1 text-[12.5px] font-medium text-white/85 backdrop-blur">
                    {chip}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Big numbers */}
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <div className="rounded-[18px] border border-white/[0.06] bg-white/[0.035] p-4">
              <div className="flex items-center justify-between">
                <p className="whitespace-nowrap text-[13.5px] text-white/50">Прослушивания за 30 дней</p>
                <span className="whitespace-nowrap rounded-full bg-emerald-400/15 px-2 py-0.5 text-[12.5px] font-semibold tabular-nums text-emerald-300">▲ 24%</span>
              </div>
              <p className="mt-1 text-[28px] font-bold tracking-[-0.03em]">
                <CountUp to={92730} />
              </p>
              <ListensChart />
              <p className="mt-1.5 flex items-center justify-between text-[12.5px] text-white/40">
                <span>
                  <span className="font-semibold text-white/80">+18 400</span> за неделю
                </span>
                <span className="whitespace-nowrap">1 — 30 дек</span>
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-1">
              <div className="rounded-[18px] border border-white/[0.06] bg-white/[0.035] p-3.5">
                <p className="flex items-center gap-1.5 text-[13.5px] text-white/50">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#ff5c8a] shadow-[0_0_10px_#ff5c8a]" /> Новые заявки
                </p>
                <p className="mt-1 text-[24px] font-bold">
                  <CountUp to={7} />
                </p>
              </div>
              <div className="rounded-[18px] border border-white/[0.06] bg-white/[0.035] p-3.5">
                <p className="text-[13.5px] text-white/50">Продано битов</p>
                <p className="mt-1 text-[24px] font-bold">
                  <CountUp to={12} />
                </p>
              </div>
            </div>
          </div>

          {/* Releases as covers */}
          <div className="mt-3 grid grid-cols-3 gap-3">
            {LABEL_ARTISTS.map((artist, i) => (
              <motion.div
                key={artist.name}
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.6, delay: 0.45 + i * 0.1, ease: [0.23, 1, 0.32, 1] }}
                className="group relative aspect-square overflow-hidden rounded-[16px] border border-white/10"
              >
                <Image src={artist.cover} alt="" fill sizes="180px" className="object-cover transition-transform duration-700 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)]:group-hover:scale-[1.08]" />
                <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(0,0,0,0.85),transparent_55%)]" />
                <div className="absolute inset-x-2.5 bottom-2.5">
                  <p className="truncate text-[14px] font-semibold">{artist.name}</p>
                  <p className={`mt-0.5 truncate text-[12px] font-medium ${artist.status === "На модерации" ? "text-amber-300" : "text-emerald-300"}`}>{artist.status}</p>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      <div className="pointer-events-none absolute -bottom-16 left-3 w-[270px] sm:-bottom-14 sm:-left-10 sm:w-[290px]">
        <AnimatePresence mode="wait">
          <motion.div
            key={event}
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
            className="flex items-start gap-3 rounded-2xl border border-white/10 bg-[#161726]/95 p-3.5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)] backdrop-blur"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#7b61ff]/25 text-[#c4b5fd]">
              <current.icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[14.5px] font-semibold">{current.title}</span>
              <span className="block text-[13.5px] text-white/50">{current.text}</span>
            </span>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

const PARTNER_POINTS = [
  { title: "Кабинет под вашим брендом", text: "Свой адрес, логотип и все артисты лейбла в одном месте." },
  { title: "Витрина услуг", text: "Запись, сведение, мастеринг — заявки приходят прямо в Telegram." },
  { title: "Продажа битов", text: "Файлы хранятся у нас, покупатель получает ссылку и PDF-лицензию." },
  { title: "Отчёты по артистам", text: "Прослушивания и статусы релизов по каждому артисту." }
];

export function PartnerSection() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-center">
      <div>
        <SectionTitle
          first="Лейблам, студиям"
          second="и продюсерам"
          text="Ведите артистов, услуги и биты на нашей платформе под своим именем. Модерация, отгрузка на площадки и отчёты — на нас."
        />
        <div className="mt-10 grid gap-x-8 sm:grid-cols-2">
          {PARTNER_POINTS.map((point, i) => (
            <motion.div
              key={point.title}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.6 }}
              transition={{ duration: 0.5, delay: i * 0.08, ease: [0.23, 1, 0.32, 1] }}
              className="border-t border-white/[0.08] py-5"
            >
              <span className="text-[13.5px] font-semibold tabular-nums text-[#a78bfa]">0{i + 1}</span>
              <span className="mt-1.5 block text-[16px] font-semibold tracking-[-0.01em]">{point.title}</span>
              <span className="mt-1 block text-[14px] leading-relaxed text-white/50">{point.text}</span>
            </motion.div>
          ))}
        </div>
        <Link
          href="/partners"
          className={ctaClass("white", "lg", "group mt-8")}
        >
          Стать партнёром
          <ArrowRight className="h-4 w-4 transition-transform [@media(hover:hover)]:group-hover:translate-x-0.5" />
        </Link>
      </div>
      <LabelCabinet />
    </div>
  );
}

/* ---------- Compact paths ---------- */

const PATHS = [
  { title: "Артистам", text: "Свой кабинет, релизы и выплаты", href: "/register", covers: ["/landing/ai-gallery/ai-cover-2.webp", "/landing/ai-gallery/ai-cover-8.webp"], soon: false },
  { title: "AI-артистам", text: "Обложки, видео и музыка", href: "/dashboard/ai-studio", covers: ["/landing/ai-gallery/ai-cover-1.webp", "/landing/ai-gallery/ai-cover-7.webp"], soon: false },
  { title: "Партнёрам", text: "Кабинет лейбла и витрина", href: "/partners", covers: ["/landing/ai-gallery/ai-cover-10.webp", "/landing/ai-gallery/ai-cover-3.webp"], soon: false },
  { title: "API", text: "Релизы, отчёты и заявки — через API", href: "/partners#api", covers: [], soon: false }
];

export function PathLinks() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {PATHS.map((path, i) => (
        <motion.div
          key={path.title}
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.5 }}
          transition={{ duration: 0.6, delay: i * 0.08, ease: [0.23, 1, 0.32, 1] }}
        >
          <Spotlight
            href={path.href}
            className="flex h-[176px] flex-col justify-between gap-4 rounded-[24px] border border-white/[0.07] bg-[linear-gradient(180deg,#14151f,#0d0e16)] p-4 sm:rounded-[28px] sm:p-5 transition duration-300 [@media(hover:hover)]:hover:-translate-y-1 hover:border-[#7b61ff]/35 active:translate-y-0 active:scale-[0.98]"
          >
            <span className="relative flex items-start justify-between gap-3">
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-[16px] font-semibold tracking-[-0.02em] sm:text-[18px]">
                  {path.title}
                  {path.soon ? <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-white/55">скоро</span> : null}
                </span>
                <span className="mt-1 block text-[13.5px] leading-snug text-white/50">{path.text}</span>
              </span>
            </span>
            <span className="relative flex items-end justify-between">
              {path.covers.length ? (
                <span className="relative h-12 w-[76px]">
                  {path.covers.map((src, c) => (
                    <span
                      key={src}
                      className={`absolute top-0 h-12 w-12 overflow-hidden rounded-xl border border-white/15 shadow-[0_10px_24px_-8px_rgba(0,0,0,0.8)] transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                        c === 0 ? "left-0 -rotate-6 [@media(hover:hover)]:group-hover:-translate-x-1 [@media(hover:hover)]:group-hover:-rotate-12" : "left-7 rotate-6 [@media(hover:hover)]:group-hover:translate-x-1 [@media(hover:hover)]:group-hover:rotate-12"
                      }`}
                    >
                      <Image src={src} alt="" fill sizes="48px" className="object-cover" />
                    </span>
                  ))}
                </span>
              ) : (
                <span className="hidden font-mono text-[13px] text-white/35 sm:inline">{"POST /requests"}</span>
              )}
              <span className="grid h-10 w-10 place-items-center rounded-full border border-white/15 text-white/70 transition duration-300 group-hover:border-transparent group-hover:bg-white group-hover:text-[#0a0b12]">
                <ArrowUpRight className="h-4 w-4 transition-transform duration-300 [@media(hover:hover)]:group-hover:rotate-45" />
              </span>
            </span>
          </Spotlight>
        </motion.div>
      ))}
    </div>
  );
}

"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, Lock, Music2, Pause, Play, Upload, Wand2 } from "lucide-react";

import { useAudioAnalyzer } from "@/components/video-snippets/use-audio-analyzer";
import type { SubscriptionStateResponse } from "@/lib/api/contracts";
import { cn } from "@/lib/utils";
import { formatSnippetTime, getEffectiveSegment } from "@/lib/video-snippets";
import type { VideoSnippetSource } from "@/lib/video-snippet-sources";

import { distributeLyrics } from "./scene/lyrics";
import { extractPalette } from "./scene/palette";
import { TEMPLATES } from "./scene/templates";
import {
  BACKGROUND_LIST,
  createDefaultSceneSettings,
  SNIPPET_FORMATS,
  TEMPLATE_LIST,
  type BackgroundId,
  type LyricLine,
  type LyricsMode,
  type LyricsPosition,
  type SceneAssets,
  type SceneSettings,
  type SnippetFormatId,
  type SpectrumStyle,
  type TemplateCategory,
  type TemplateId,
  type TextAnimation
} from "./scene/types";
import { SceneThumb } from "./scene-thumb";
import { StudioExport } from "./studio-export";
import { StudioShareKit } from "./studio-share-kit";
import { StudioPreview } from "./studio-preview";
import { StudioWaveform } from "./studio-waveform";

type InspectorTab = "template" | "background" | "fx" | "text" | "layout" | "lyrics";
type SnippetLength = 15 | 30 | 60;

const CATEGORY_LABELS: Array<{ id: TemplateCategory | "all"; label: string }> = [
  { id: "all", label: "Все" },
  { id: "classic", label: "Классика" },
  { id: "design", label: "Дизайнерские" },
  { id: "audio", label: "На звук" }
];

const CTA_PRESETS = ["Слушай на всех площадках", "Пре-сейв по ссылке", "Уже вышел", "Новый трек"];

const SPECTRUM_OPTIONS: Array<{ id: SpectrumStyle; label: string }> = [
  { id: "bars", label: "Столбики" },
  { id: "line", label: "Линия" },
  { id: "dots", label: "Точки" },
  { id: "off", label: "Без спектра" }
];

const TEXT_ANIMATIONS: Array<{ id: TextAnimation; label: string }> = [
  { id: "static", label: "Статично" },
  { id: "fade", label: "Плавное появление" },
  { id: "kinetic", label: "Кинетика" },
  { id: "bass", label: "Пульс от баса" }
];

const MONTHS = ["ЯНВ", "ФЕВ", "МАР", "АПР", "МАЯ", "ИЮН", "ИЮЛ", "АВГ", "СЕН", "ОКТ", "НОЯ", "ДЕК"];

function badgeForRelease(releaseDate: string) {
  const date = new Date(releaseDate);
  if (Number.isNaN(date.getTime())) return "НОВЫЙ СИНГЛ";
  return date.getTime() > Date.now() ? `ПРЕМЬЕРА · ${date.getDate()} ${MONTHS[date.getMonth()]}` : "УЖЕ НА ПЛОЩАДКАХ";
}

function displayLink(url: string | null) {
  if (!url) return "";
  let readable = url;
  try {
    readable = decodeURI(url);
  } catch {
    readable = url;
  }
  return readable.replace(/^https?:\/\//u, "").replace(/\/$/u, "");
}

function Chip(props: { active?: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      aria-pressed={props.active}
      className={cn(
        "min-h-9 rounded-full border px-3.5 text-[13px] font-medium transition-colors disabled:opacity-50",
        props.active ? "border-[#8b72ff]/70 bg-[#7b61ff]/20 text-white" : "border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/[0.08]"
      )}
    >
      {props.children}
    </button>
  );
}

function Toggle(props: { label: string; hint?: string; checked: boolean; onChange: (value: boolean) => void; locked?: boolean }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <span className="flex flex-col gap-0.5 text-[14px] text-white">
        <span className="flex items-center gap-1.5">
          {props.label}
          {props.locked ? <Lock className="h-3.5 w-3.5 text-white/50" aria-label="Только в PRO" /> : null}
        </span>
        {props.hint ? <span className="text-[12px] text-white/60">{props.hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={props.checked}
        aria-label={props.label}
        onClick={() => props.onChange(!props.checked)}
        className={cn("relative h-6 w-[42px] shrink-0 rounded-full transition-colors", props.checked ? "bg-[#7b61ff]" : "bg-[#2a2d44]")}
      >
        <span className={cn("absolute top-[3px] h-[18px] w-[18px] rounded-full transition-all", props.checked ? "left-[21px] bg-white" : "left-[3px] bg-[#9a98ab]")} />
      </button>
    </div>
  );
}

function Slider(props: { label: string; value: number; onChange: (value: number) => void }) {
  const id = React.useId();
  return (
    <label htmlFor={id} className="flex flex-col gap-1.5 text-[14px] text-white">
      <span className="flex justify-between">
        {props.label}
        <span className="tabular-nums text-white/65">{Math.round(props.value * 100)}%</span>
      </span>
      <input id={id} type="range" min={0} max={100} value={Math.round(props.value * 100)} onChange={(event) => props.onChange(Number(event.target.value) / 100)} className="w-full accent-[#7b61ff]" />
    </label>
  );
}

function RangeSlider(props: { label: string; value: number; min: number; max: number; step: number; format: (value: number) => string; onChange: (value: number) => void }) {
  const id = React.useId();
  return (
    <label htmlFor={id} className="flex flex-col gap-1.5 text-[14px] text-white">
      <span className="flex justify-between">
        {props.label}
        <span className="tabular-nums text-white/65">{props.format(props.value)}</span>
      </span>
      <input
        id={id}
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(event) => props.onChange(Number(event.target.value))}
        className="w-full accent-[#7b61ff]"
      />
    </label>
  );
}

const signedPercent = (value: number) => `${value > 0 ? "+" : ""}${Math.round(value * 100)}%`;

const LYRICS_MODES: Array<{ id: LyricsMode; label: string }> = [
  { id: "off", label: "Выкл" },
  { id: "karaoke", label: "Караоке" },
  { id: "background", label: "На фоне" }
];

const LYRICS_POSITIONS: Array<{ id: LyricsPosition; label: string }> = [
  { id: "bottom", label: "Снизу" },
  { id: "top", label: "Сверху" }
];

function releaseOptionLabel(item: VideoSnippetSource, all: VideoSnippetSource[]) {
  const base = `${item.title} — ${item.artist}`;
  // Two releases with the same name are told apart by their date.
  const twins = all.filter((other) => other.title === item.title && other.artist === item.artist).length > 1;
  if (!twins) return base;
  const date = new Date(item.releaseDate);
  return Number.isNaN(date.getTime()) ? base : `${base} · ${date.toLocaleDateString("ru-RU")}`;
}

function sampleBadge() {
  const date = new Date(Date.now() + 7 * 24 * 3600 * 1000);
  return `ПРЕМЬЕРА · ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** Keeps each line's timing when the text is edited; new lines continue after the last one. */
function linesFromText(text: string, previous: LyricLine[], clipStart: number) {
  const texts = text.split("\n").map((line) => line.trim()).filter(Boolean);
  let lastStart = clipStart - 2.5;
  return texts.map((line, index) => {
    const start = previous[index]?.start ?? lastStart + 2.5;
    lastStart = start;
    return { text: line, start };
  });
}

function SectionTitle(props: { children: React.ReactNode }) {
  return <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-white/60">{props.children}</div>;
}

export function SnippetStudio(props: {
  initialSeed?: { title?: string; artist?: string; coverUrl?: string; audioUrl?: string; releaseId?: string };
}) {
  const seed = props.initialSeed;
  const [settings, setSettings] = React.useState<SceneSettings>(() => {
    const initial = createDefaultSceneSettings();
    initial.text.title = seed?.title ?? "";
    initial.text.artist = seed?.artist ?? "";
    return initial;
  });
  const [format, setFormat] = React.useState<SnippetFormatId>("story");
  const [length, setLength] = React.useState<SnippetLength>(15);
  const [clipStart, setClipStart] = React.useState(0);
  const [tab, setTab] = React.useState<InspectorTab>("template");
  const [category, setCategory] = React.useState<TemplateCategory | "all">("all");
  const [showSafeZones, setShowSafeZones] = React.useState(false);
  const [autoPalette, setAutoPalette] = React.useState(true);

  const [sources, setSources] = React.useState<VideoSnippetSource[] | null>(null);
  const [releaseId, setReleaseId] = React.useState<string>("");
  const [trackIndex, setTrackIndex] = React.useState<number | null>(null);
  const [audioUrl, setAudioUrl] = React.useState<string | null>(seed?.audioUrl ?? null);
  const [audioFile, setAudioFile] = React.useState<File | null>(null);
  const [audioStatus, setAudioStatus] = React.useState<string | null>(null);
  const [coverUrl, setCoverUrl] = React.useState<string | null>(seed?.coverUrl ?? null);
  const [assets, setAssets] = React.useState<SceneAssets>({ cover: null, coverKey: "none" });
  const [plan, setPlan] = React.useState<string | null>(null);
  const uploadedCoverUrlRef = React.useRef<string | null>(null);
  const [lyricsText, setLyricsText] = React.useState("");
  const [syncIndex, setSyncIndex] = React.useState<number | null>(null);
  const inspectorRef = React.useRef<HTMLElement | null>(null);
  const previewRef = React.useRef<HTMLElement | null>(null);
  const [previewOnScreen, setPreviewOnScreen] = React.useState(true);
  const [inspectorOnScreen, setInspectorOnScreen] = React.useState(false);
  const [isNarrow, setIsNarrow] = React.useState(false);

  // Phones: when the big preview scrolls away while settings are edited, a small one follows along.
  React.useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const syncNarrow = () => setIsNarrow(media.matches);
    syncNarrow();
    media.addEventListener("change", syncNarrow);
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === previewRef.current) setPreviewOnScreen(entry.isIntersecting);
        if (entry.target === inspectorRef.current) setInspectorOnScreen(entry.isIntersecting);
      }
    }, { threshold: 0.15 });
    if (previewRef.current) observer.observe(previewRef.current);
    if (inspectorRef.current) observer.observe(inspectorRef.current);
    return () => {
      media.removeEventListener("change", syncNarrow);
      observer.disconnect();
    };
  }, []);

  const canRemoveWatermark = plan === "PRO" || plan === "ENTERPRISE";
  const source = sources?.find((item) => item.releaseId === releaseId) ?? null;

  const { analysisRef, analysis, resolvedAudioBuffer, currentTime, durationSeconds, isPlaying, isReady, play, pause, stop } = useAudioAnalyzer({
    audioUrl: audioFile ? null : audioUrl,
    audioFile,
    audioBuffer: null,
    autoDetectEnabled: true,
    startOffset: clipStart
  });

  const trackDuration = durationSeconds || resolvedAudioBuffer?.duration || 0;
  const segment = getEffectiveSegment({ audioDuration: trackDuration, startTime: clipStart, requestedDuration: length });
  const clipDuration = segment.durationSeconds || length;
  const dropTrackTime = analysis.confidence > 0 ? analysis.dropAt : null;

  const updateSettings = React.useCallback((patch: Partial<SceneSettings>) => setSettings((current) => ({ ...current, ...patch })), []);
  const updateText = (patch: Partial<SceneSettings["text"]>) => setSettings((current) => ({ ...current, text: { ...current.text, ...patch } }));
  const updateFx = (patch: Partial<SceneSettings["fx"]>) => setSettings((current) => ({ ...current, fx: { ...current.fx, ...patch } }));
  const updateLayout = (patch: Partial<SceneSettings["layout"]>) => setSettings((current) => ({ ...current, layout: { ...current.layout, ...patch } }));
  const updateLyrics = (patch: Partial<SceneSettings["lyrics"]>) => setSettings((current) => ({ ...current, lyrics: { ...current.lyrics, ...patch } }));

  // The scene draws its type with these families, in the preview and in the exported file alike.
  React.useEffect(() => {
    const id = "snippet-studio-fonts";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap";
    document.head.appendChild(link);
  }, []);

  // Releases from the catalogue.
  React.useEffect(() => {
    let active = true;
    fetch("/api/dashboard/video-snippets/sources", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { sources: [] }))
      .then((payload: { sources?: VideoSnippetSource[] }) => {
        if (active) setSources(payload.sources ?? []);
      })
      .catch(() => active && setSources([]));
    fetch("/api/subscription", { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<SubscriptionStateResponse>) : null))
      .then((payload) => {
        if (active && payload) setPlan(payload.subscription.currentPlan ?? payload.subscription.plan ?? "STANDARD");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Cover → image + palette.
  React.useEffect(() => {
    if (!coverUrl) {
      setAssets({ cover: null, coverKey: "none" });
      return;
    }
    let active = true;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => {
      if (!active) return;
      setAssets({ cover: image, coverKey: coverUrl });
      if (autoPalette) setSettings((current) => ({ ...current, palette: extractPalette(image) }));
    };
    image.onerror = () => active && setAssets({ cover: null, coverKey: "none" });
    image.src = coverUrl;
    return () => {
      active = false;
    };
    // The palette is re-read only when the cover changes, not when auto mode is toggled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverUrl]);

  React.useEffect(() => () => {
    if (uploadedCoverUrlRef.current) URL.revokeObjectURL(uploadedCoverUrlRef.current);
  }, []);

  // Jump to the best moment once the analysis of a new track arrives.
  React.useEffect(() => {
    if (analysis.confidence <= 0 || trackDuration <= 0) return;
    const preferred = analysis.chorusStart > 0 ? analysis.chorusStart : analysis.dropAt - length * 0.35;
    setClipStart(getEffectiveSegment({ audioDuration: trackDuration, startTime: preferred, requestedDuration: length }).startTime);
    // Only a new analysis (new track) should move the selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis]);

  const selectRelease = async (nextId: string, nextTrack?: number) => {
    await stop();
    setReleaseId(nextId);
    const next = sources?.find((item) => item.releaseId === nextId);
    if (!next) return;
    const index = nextTrack ?? next.tracks[0]?.index ?? 0;
    setTrackIndex(index);
    setAudioFile(null);
    setCoverUrl(next.coverUrl);
    setSettings((current) => ({
      ...current,
      text: {
        ...current.text,
        title: next.tracks.find((track) => track.index === index)?.title || next.title,
        artist: next.artist,
        badge: badgeForRelease(next.releaseDate),
        cta: new Date(next.releaseDate).getTime() > Date.now() ? "Пре-сейв по ссылке" : "Слушай на всех площадках",
        link: displayLink(next.smartLinkUrl)
      }
    }));
    setAudioUrl(null);
    setAudioStatus("Ищем аудио трека…");
    // Old releases are looked up in the archive, which takes a while: say so instead of a silent spinner.
    const slowHint = window.setTimeout(() => {
      setAudioStatus((current) => (current === "Ищем аудио трека…" ? "Ищем аудио трека в архиве — ещё несколько секунд…" : current));
    }, 3500);
    try {
      const response = await fetch(`/api/dashboard/video-snippets/sources/${nextId}/audio?track=${index}`, { cache: "no-store" });
      window.clearTimeout(slowHint);
      const payload = (await response.json()) as { audioUrl?: string; error?: string };
      if (!response.ok || !payload.audioUrl) {
        setAudioStatus(payload.error ? `${payload.error.replace(/\.$/u, "")} — загрузи файл через «Свой трек».` : "Аудио трека не найдено — загрузи файл через «Свой трек».");
        return;
      }
      setAudioUrl(payload.audioUrl);
      setAudioStatus(null);
    } catch {
      window.clearTimeout(slowHint);
      setAudioStatus("Не удалось загрузить аудио — загрузи файл вручную.");
    }
  };

  // Opened from a notification or a release page: pick that release once the catalogue loads.
  const seedReleaseId = seed?.releaseId;
  const seededReleaseRef = React.useRef(false);
  React.useEffect(() => {
    if (seededReleaseRef.current || !seedReleaseId || !sources) return;
    seededReleaseRef.current = true;
    if (sources.some((item) => item.releaseId === seedReleaseId)) void selectRelease(seedReleaseId);
    // Runs once, when the catalogue arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources, seedReleaseId]);

  const onAudioUpload = async (file: File | null) => {
    if (!file) return;
    await stop();
    setAudioFile(file);
    setAudioStatus(null);
    if (!settings.text.title) updateText({ title: file.name.replace(/\.[^.]+$/u, "") });
  };

  const onCoverUpload = (file: File | null) => {
    if (!file) return;
    if (uploadedCoverUrlRef.current) URL.revokeObjectURL(uploadedCoverUrlRef.current);
    const url = URL.createObjectURL(file);
    uploadedCoverUrlRef.current = url;
    setCoverUrl(url);
  };

  const changeClipStart = (time: number) => {
    if (isPlaying) void stop();
    setClipStart(time);
  };

  const onLyricsTextChange = (text: string) => {
    setLyricsText(text);
    setSettings((current) => ({
      ...current,
      lyrics: {
        ...current.lyrics,
        mode: current.lyrics.mode === "off" && text.trim() ? "karaoke" : current.lyrics.mode,
        lines: linesFromText(text, current.lyrics.lines, segment.startTime)
      }
    }));
  };

  const spreadLyrics = () => {
    updateLyrics({ lines: distributeLyrics(settings.lyrics.lines.map((line) => line.text), segment.startTime, clipDuration) });
  };

  // Tap sync: play the clip and press "next line" (or Space) as each line starts.
  const startTapSync = async () => {
    if (!settings.lyrics.lines.length || !isReady) return;
    setSyncIndex(0);
    if (settings.lyrics.mode === "off") updateLyrics({ mode: "karaoke" });
    await play({ fromTime: segment.startTime, durationSeconds: clipDuration });
  };

  const stampLine = React.useCallback(() => {
    setSyncIndex((index) => {
      if (index === null) return null;
      const time = analysisRef.current?.currentTime ?? currentTime;
      setSettings((current) => {
        const lines = current.lyrics.lines.map((line, lineIndex) => (lineIndex === index ? { ...line, start: Math.round(time * 100) / 100 } : line));
        return { ...current, lyrics: { ...current.lyrics, lines } };
      });
      const next = index + 1;
      return next >= settings.lyrics.lines.length ? null : next;
    });
  }, [analysisRef, currentTime, settings.lyrics.lines.length]);

  React.useEffect(() => {
    if (syncIndex === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      event.preventDefault();
      stampLine();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stampLine, syncIndex]);

  React.useEffect(() => {
    if (syncIndex !== null && !isPlaying) setSyncIndex(null);
    // Stopping playback ends a sync pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);

  const nudgeLine = (index: number, delta: number) => {
    updateLyrics({ lines: settings.lyrics.lines.map((line, lineIndex) => (lineIndex === index ? { ...line, start: Math.max(0, Math.round((line.start + delta) * 100) / 100) } : line)) });
  };

  const togglePlay = async () => {
    if (isPlaying) {
      await pause();
      return;
    }
    const inside = currentTime >= segment.startTime && currentTime < segment.endTime - 0.1;
    const from = inside ? currentTime : segment.startTime;
    await play({ fromTime: from, durationSeconds: Math.max(0.1, segment.endTime - from) });
  };

  const applyBestMoment = () => {
    if (analysis.confidence <= 0) return;
    const preferred = analysis.chorusStart > 0 ? analysis.chorusStart : analysis.dropAt - length * 0.35;
    changeClipStart(getEffectiveSegment({ audioDuration: trackDuration, startTime: preferred, requestedDuration: length }).startTime);
  };

  const markers = analysis.confidence > 0
    ? [
        { time: analysis.chorusStart, label: "Припев", tone: "violet" as const },
        { time: analysis.dropAt, label: "Дроп", tone: "mint" as const }
      ].filter((marker) => marker.time > 0 && marker.time < trackDuration)
    : [];

  const templateKeepsBackground = Boolean(TEMPLATES[settings.template].keepsOwnBackground);
  const fileBase = (settings.text.title || "snippet").toLowerCase().replace(/[^a-z0-9а-яё]+/giu, "-").replace(/^-+|-+$/gu, "") || "snippet";
  const exportBlocker = !isReady || !resolvedAudioBuffer ? "Сначала выбери релиз или загрузи трек" : null;

  const missingFields = [!settings.text.title.trim() ? "название" : null, !settings.text.artist.trim() ? "артист" : null].filter(Boolean);
  const exportNotice = missingFields.length
    ? {
        text: `Не указан${missingFields.length > 1 ? "ы" : ""} ${missingFields.join(" и ")} — в ролике ${missingFields.length > 1 ? "их" : "этой строки"} не будет.`,
        onFix: () => {
          setTab("text");
          inspectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
    : null;

  const showMiniPreview = isNarrow && isReady && !previewOnScreen && inspectorOnScreen;

  const thumbSettings = React.useMemo(() => ({ ...settings, fx: { ...settings.fx, glow: 0 } }), [settings]);
  const visibleTemplates = TEMPLATE_LIST.filter((template) => category === "all" || template.category === category);

  const card = "rounded-[20px] border border-white/[0.08] bg-[#161826] p-4 sm:p-5";

  return (
    <div className="flex flex-col gap-5 text-white">
      {/* Source */}
      <section aria-label="Релиз и трек" className={cn(card, "flex items-center gap-4")}>
        <div className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-2xl bg-white/[0.06] shadow-[0_12px_30px_-12px_rgba(0,0,0,0.7)] ring-1 ring-white/10">
          {coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={coverUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <Music2 className="absolute inset-0 m-auto h-7 w-7 text-white/35" />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/50">Трек для сниппета</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[220px] flex-[1_1_260px]">
              <span className="sr-only">Релиз из каталога</span>
              <select
                value={releaseId}
                onChange={(event) => void selectRelease(event.target.value)}
                className="h-12 w-full appearance-none truncate rounded-2xl border border-white/10 bg-white/[0.04] pl-4 pr-10 text-[15px] font-semibold text-white transition-colors hover:border-white/20 focus:border-[#8b72ff]/70 focus:outline-none"
              >
                <option value="">{sources === null ? "Загружаем релизы…" : sources.length ? "Выбери релиз из каталога" : "Релизов с треками пока нет"}</option>
                {(sources ?? []).map((item) => (
                  <option key={item.releaseId} value={item.releaseId}>
                    {releaseOptionLabel(item, sources ?? [])}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-4 top-4 h-4 w-4 text-white/55" />
            </label>
            {source && source.tracks.length > 1 ? (
              <label className="relative min-w-[160px] flex-[0_1_220px]">
                <span className="sr-only">Трек</span>
                <select
                  value={trackIndex ?? ""}
                  onChange={(event) => void selectRelease(releaseId, Number(event.target.value))}
                  className="h-12 w-full appearance-none truncate rounded-2xl border border-white/10 bg-white/[0.04] pl-4 pr-10 text-[14px] font-medium text-white hover:border-white/20 focus:border-[#8b72ff]/70 focus:outline-none"
                >
                  {source.tracks.map((track) => (
                    <option key={track.index} value={track.index}>
                      {track.title}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-4 top-4 h-4 w-4 text-white/55" />
              </label>
            ) : null}
            <div className="flex h-12 shrink-0 items-center rounded-2xl border border-white/10 bg-white/[0.04] p-1">
              <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-white/85 hover:bg-white/[0.08]">
                <Upload className="h-4 w-4" /> Свой трек
                <input type="file" accept=".mp3,.wav,.m4a,.aac,audio/*" className="sr-only" onChange={(event) => void onAudioUpload(event.target.files?.[0] ?? null)} />
              </label>
              <span aria-hidden="true" className="h-5 w-px bg-white/10" />
              <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-white/85 hover:bg-white/[0.08]">
                <Upload className="h-4 w-4" /> Обложка
                <input type="file" accept=".jpg,.jpeg,.png,.webp,image/*" className="sr-only" onChange={(event) => onCoverUpload(event.target.files?.[0] ?? null)} />
              </label>
            </div>
          </div>
          <span className="flex min-w-0 items-start gap-2 text-[12px] leading-snug text-white/60">
            <span
              aria-hidden="true"
              className={cn(
                "mt-[5px] h-2 w-2 shrink-0 rounded-full",
                isReady ? "bg-[#7df0c4]" : audioStatus && !audioStatus.startsWith("Ищем") ? "bg-rose-400" : releaseId || audioFile ? "animate-pulse bg-amber-300" : "bg-white/25"
              )}
            />
            <span className="min-w-0 sm:truncate">
              {audioStatus ??
                (isReady
                  ? `${audioFile ? audioFile.name : "Трек загружен"} · ${formatSnippetTime(trackDuration)} · фрагмент ${formatSnippetTime(segment.startTime)}–${formatSnippetTime(segment.endTime)}`
                  : audioFile || releaseId
                    ? "Загружаем трек…"
                    : "Выбери релиз — обложка, название и смарт-линк подставятся сами")}
            </span>
            {audioStatus && releaseId && !audioStatus.startsWith("Ищем") ? (
              <button type="button" onClick={() => void selectRelease(releaseId, trackIndex ?? undefined)} className="shrink-0 font-semibold text-[#b3a6ff] hover:text-[#d6ceff]">
                Повторить
              </button>
            ) : null}
          </span>
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-5">
        {/* Stage */}
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
          <section ref={previewRef} aria-label="Превью" className={card}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div role="group" aria-label="Формат" className="flex gap-1 rounded-[13px] bg-[#11131f] p-1">
                {(Object.keys(SNIPPET_FORMATS) as SnippetFormatId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={format === id}
                    onClick={() => setFormat(id)}
                    className={cn("min-h-[38px] rounded-[10px] px-3.5 text-[13px] font-semibold", format === id ? "bg-[#2a2d44] text-white" : "text-white/70 hover:text-white")}
                  >
                    {SNIPPET_FORMATS[id].label}
                  </button>
                ))}
              </div>
              {format === "story" ? <Toggle label="Безопасные зоны" checked={showSafeZones} onChange={setShowSafeZones} /> : null}
            </div>
            <div
              className="flex items-center justify-center rounded-2xl p-4"
              style={{ backgroundColor: "#0e101b", backgroundImage: "radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1px)", backgroundSize: "18px 18px" }}
            >
              <StudioPreview
                format={format}
                settings={settings}
                assets={assets}
                clipStart={segment.startTime}
                clipDuration={clipDuration}
                trackDuration={trackDuration}
                dropTrackTime={dropTrackTime}
                isPlaying={isPlaying}
                analysisRef={analysisRef}
                showSafeZones={showSafeZones}
                active={previewOnScreen}
                className={format === "story" ? "w-full max-w-[340px]" : format === "square" ? "w-full max-w-[460px]" : "w-full max-w-[640px]"}
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void togglePlay()}
                disabled={!isReady}
                aria-label={isPlaying ? "Пауза" : "Воспроизвести фрагмент"}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#14112e] disabled:opacity-40"
              >
                {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5" />}
              </button>
              <span className="text-[14px] tabular-nums">
                {formatSnippetTime(segment.startTime)} – {formatSnippetTime(segment.endTime)}
                <span className="text-white/60"> · {Math.round(clipDuration)} с</span>
              </span>
              <span className="ml-auto text-[12px] text-white/55">Превью = готовое видео, кадр в кадр</span>
            </div>
          </section>

          <section aria-label="Фрагмент трека" className={cn(card, "flex flex-col gap-4")}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-2 font-display text-[16px] font-semibold">Фрагмент</span>
              <Chip onClick={applyBestMoment} disabled={analysis.confidence <= 0}>
                <span className="inline-flex items-center gap-1.5">
                  <Wand2 className="h-3.5 w-3.5" /> Авто: лучший момент
                </span>
              </Chip>
              {([15, 30, 60] as const).map((value) => (
                <Chip key={value} active={length === value} onClick={() => setLength(value)}>
                  {value} с
                </Chip>
              ))}
            </div>
            <StudioWaveform
              audioBuffer={resolvedAudioBuffer}
              trackDuration={trackDuration}
              clipStart={segment.startTime}
              clipDuration={clipDuration}
              currentTime={currentTime}
              isPlaying={isPlaying}
              markers={markers}
              onClipStartChange={changeClipStart}
            />
          </section>
        </div>

        {/* Inspector */}
        <aside ref={inspectorRef} className={cn(card, "flex min-w-0 flex-[1_1_340px] scroll-mt-4 flex-col gap-4 pt-2 lg:max-w-[420px]")}>
          <div role="tablist" aria-label="Настройки" className="flex justify-between gap-1 border-b border-white/[0.08]">
            {(
              [
                ["template", "Шаблон"],
                ["background", "Фон"],
                ["fx", "Эффекты"],
                ["text", "Текст"],
                ["layout", "Макет"],
                ["lyrics", "Песня"]
              ] as Array<[InspectorTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  "-mb-px shrink-0 border-b-2 py-3 text-[13px] font-semibold transition-colors sm:text-[14px]",
                  tab === id ? "border-[#7b61ff] text-white" : "border-transparent text-white/65 hover:text-white"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "template" ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_LABELS.map((item) => (
                  <Chip key={item.id} active={category === item.id} onClick={() => setCategory(item.id)}>
                    {item.label}
                  </Chip>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {visibleTemplates.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    aria-pressed={settings.template === template.id}
                    onClick={() => updateSettings({ template: template.id as TemplateId })}
                    title={template.description}
                    className={cn(
                      "flex flex-col gap-1.5 rounded-[14px] border bg-[#1b1e2e] p-1.5 text-left",
                      settings.template === template.id ? "border-[#8b72ff] shadow-[0_0_0_3px_rgba(123,97,255,0.28)]" : "border-white/[0.08] hover:border-white/20"
                    )}
                  >
                    <SceneThumb settings={{ ...thumbSettings, template: template.id }} assets={assets} width={135} height={240} className="aspect-[9/16] w-full rounded-[10px]" />
                    <span className="px-1 pb-0.5 text-[12px] font-semibold">{template.name}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {tab === "background" ? (
            <div className="flex flex-col gap-4">
              {templateKeepsBackground ? (
                <p className="rounded-xl border border-amber-300/30 bg-amber-300/[0.06] px-3 py-2.5 text-[12px] leading-relaxed text-amber-100/85">
                  «{TEMPLATE_LIST.find((item) => item.id === settings.template)?.name}» построен вокруг своего фона, поэтому живой фон к нему не применяется. Он работает во всех остальных шаблонах.
                </p>
              ) : null}
              <div className="grid grid-cols-3 gap-2">
                {BACKGROUND_LIST.map((background) => (
                  <button
                    key={background.id}
                    type="button"
                    aria-pressed={settings.background === background.id}
                    onClick={() => updateSettings({ background: background.id as BackgroundId })}
                    title={background.description}
                    className={cn(
                      "flex flex-col gap-1.5 rounded-xl border bg-[#1b1e2e] p-1 text-left",
                      settings.background === background.id ? "border-[#8b72ff] shadow-[0_0_0_3px_rgba(123,97,255,0.28)]" : "border-white/[0.08] hover:border-white/20"
                    )}
                  >
                    <SceneThumb
                      settings={{ ...thumbSettings, template: "premiere", background: background.id, text: { ...settings.text, title: " ", artist: " ", cta: "", badge: "", link: "" }, spectrum: "off" }}
                      assets={assets}
                      width={90}
                      height={140}
                      className="aspect-[9/14] w-full rounded-lg"
                    />
                    <span className="px-0.5 pb-0.5 text-[11px] font-semibold leading-tight">{background.name}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-[13px] text-white/75">Скорость перетекания</span>
                <div role="group" aria-label="Скорость" className="flex gap-1 rounded-[13px] bg-[#11131f] p-1">
                  {(["Медленно", "Спокойно", "Живо"] as const).map((label, index) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={settings.backgroundSpeed === index}
                      onClick={() => updateSettings({ backgroundSpeed: index as 0 | 1 | 2 })}
                      className={cn("min-h-[38px] flex-1 rounded-[10px] text-[13px] font-semibold", settings.backgroundSpeed === index ? "bg-[#2a2d44] text-white" : "text-white/70")}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <Slider label="Размытие" value={settings.backgroundBlur} onChange={(value) => updateSettings({ backgroundBlur: value })} />
              <Toggle label="Дышит в такт басу" hint="Фон слегка вздрагивает на бочку" checked={settings.backgroundBeat} onChange={(value) => updateSettings({ backgroundBeat: value })} />
              <Toggle label="Зерно плёнки" hint="Убирает «пластиковость» градиента" checked={settings.grain} onChange={(value) => updateSettings({ grain: value })} />
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[14px] font-semibold">Палитра</span>
                  <Chip
                    active={autoPalette}
                    onClick={() => {
                      const next = !autoPalette;
                      setAutoPalette(next);
                      if (next && assets.cover) updateSettings({ palette: extractPalette(assets.cover) });
                    }}
                  >
                    Из обложки
                  </Chip>
                </div>
                <div className="flex gap-2">
                  {settings.palette.map((color, index) => (
                    <label key={index} className="relative h-10 w-10 cursor-pointer overflow-hidden rounded-[10px] ring-1 ring-white/15" style={{ background: color }}>
                      <span className="sr-only">Цвет {index + 1}</span>
                      <input
                        type="color"
                        value={color.startsWith("#") ? color : "#7b61ff"}
                        onChange={(event) => {
                          setAutoPalette(false);
                          const palette = [...settings.palette] as SceneSettings["palette"];
                          palette[index] = event.target.value;
                          updateSettings({ palette });
                        }}
                        className="absolute inset-0 cursor-pointer opacity-0"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {tab === "fx" ? (
            <div className="flex flex-col gap-4">
              <SectionTitle>Реакция на звук</SectionTitle>
              <Slider label="Пульс обложки от баса" value={settings.fx.bassPulse} onChange={(value) => updateFx({ bassPulse: value })} />
              <Slider label="Наезд камеры на бочку" value={settings.fx.cameraZoom} onChange={(value) => updateFx({ cameraZoom: value })} />
              <Slider label="Свечение на пиках" value={settings.fx.glow} onChange={(value) => updateFx({ glow: value })} />
              <Toggle label="Удар на дропе" hint={dropTrackTime !== null ? `Зум и вспышка в ${formatSnippetTime(dropTrackTime)}` : "Сработает, когда найдём дроп"} checked={settings.fx.dropHit} onChange={(value) => updateFx({ dropHit: value })} />
              <Toggle label="Глитч на бочку" hint="RGB-сдвиг и полосы на каждую долю" checked={settings.fx.kickGlitch} onChange={(value) => updateFx({ kickGlitch: value })} />
              <Toggle label="Тряска камеры" hint="На самых громких местах" checked={settings.fx.shake} onChange={(value) => updateFx({ shake: value })} />
              <Toggle label="Вспышка" hint="Мягкая, без стробоскопа" checked={settings.fx.flash} onChange={(value) => updateFx({ flash: value })} />
              <Toggle label="Блёстки на бит" hint="Звёздочки вокруг обложки на каждую бочку" checked={settings.fx.sparkles} onChange={(value) => updateFx({ sparkles: value })} />
              <SectionTitle>Атмосфера</SectionTitle>
              <Toggle label="Медленный наезд" hint="Обложка плавно приближается за весь ролик" checked={settings.fx.kenBurns} onChange={(value) => updateFx({ kenBurns: value })} />
              <Toggle label="Частицы" hint="Мягкая пыль в воздухе, ярче на басу" checked={settings.fx.particles} onChange={(value) => updateFx({ particles: value })} />
              <Toggle label="Световые блики" hint="Тёплый свет проходит по кадру, вспыхивает на дропе" checked={settings.fx.lightLeak} onChange={(value) => updateFx({ lightLeak: value })} />
              <Toggle label="Кинорамка" hint="Чёрные полосы сверху и снизу" checked={settings.fx.letterbox} onChange={(value) => updateFx({ letterbox: value })} />
              <SectionTitle>Спектр</SectionTitle>
              <div className="flex flex-wrap gap-1.5">
                {SPECTRUM_OPTIONS.map((option) => (
                  <Chip key={option.id} active={settings.spectrum === option.id} onClick={() => updateSettings({ spectrum: option.id })}>
                    {option.label}
                  </Chip>
                ))}
              </div>
            </div>
          ) : null}

          {tab === "layout" ? (
            <div className="flex flex-col gap-4">
              <RangeSlider
                label="Живость шаблона"
                value={settings.motion}
                min={0}
                max={1}
                step={0.05}
                format={(value) => (value === 0 ? "статично" : `${Math.round(value * 100)}%`)}
                onChange={(value) => updateSettings({ motion: value })}
              />
              <p className="-mt-2 text-[12px] text-white/55">Обложка, телефон или пластинка плавно парят и покачиваются — даже между битами.</p>
              <SectionTitle>Обложка</SectionTitle>
              <RangeSlider label="Размер" value={settings.layout.coverScale} min={0.6} max={1.4} step={0.02} format={(value) => `${Math.round(value * 100)}%`} onChange={(value) => updateLayout({ coverScale: value })} />
              <RangeSlider label="Выше / ниже" value={settings.layout.coverShiftY} min={-0.25} max={0.25} step={0.01} format={signedPercent} onChange={(value) => updateLayout({ coverShiftY: value })} />
              <SectionTitle>Текст</SectionTitle>
              <RangeSlider label="Выше / ниже" value={settings.layout.textShiftY} min={-0.25} max={0.25} step={0.01} format={signedPercent} onChange={(value) => updateLayout({ textShiftY: value })} />
              <button
                type="button"
                onClick={() => updateLayout({ coverScale: 1, coverShiftY: 0, textShiftY: 0 })}
                className="self-start text-[13px] font-semibold text-[#b3a6ff] hover:text-[#d6ceff]"
              >
                Сбросить макет
              </button>
            </div>
          ) : null}

          {tab === "lyrics" ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-1.5">
                {LYRICS_MODES.map((mode) => (
                  <Chip key={mode.id} active={settings.lyrics.mode === mode.id} onClick={() => updateLyrics({ mode: mode.id })}>
                    {mode.label}
                  </Chip>
                ))}
              </div>
              {settings.lyrics.mode === "karaoke" ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[13px] text-white/70">Строка</span>
                  {LYRICS_POSITIONS.map((position) => (
                    <Chip key={position.id} active={(settings.lyrics.position === "top" ? "top" : "bottom") === position.id} onClick={() => updateLyrics({ position: position.id })}>
                      {position.label}
                    </Chip>
                  ))}
                </div>
              ) : null}
              <label className="flex flex-col gap-1.5 text-[13px] text-white/75">
                Текст песни — каждая строка с новой строки
                <textarea
                  value={lyricsText}
                  onChange={(event) => onLyricsTextChange(event.target.value)}
                  rows={6}
                  placeholder={"Первая строка припева\nВторая строка\nТретья строка"}
                  className="resize-y rounded-[10px] border border-white/10 bg-[#11131f] px-3 py-2.5 text-[14px] leading-relaxed text-white placeholder:text-white/30"
                />
              </label>
              {settings.lyrics.lines.length ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    {syncIndex === null ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void startTapSync()}
                          disabled={!isReady}
                          className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#7b61ff] px-4 text-[13px] font-semibold text-white hover:bg-[#8b72ff] disabled:opacity-50"
                        >
                          <Play className="h-4 w-4" /> Разметить нажатиями
                        </button>
                        <Chip onClick={spreadLyrics}>Разложить ровно по фрагменту</Chip>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={stampLine}
                        className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#7df0c4] px-4 text-[14px] font-bold text-[#0b0f1a]"
                      >
                        Строка {syncIndex + 1} началась · Пробел
                      </button>
                    )}
                  </div>
                  {syncIndex !== null ? (
                    <p className="-mt-2 text-[12px] text-white/60">Жми, когда начинается строка: «{settings.lyrics.lines[syncIndex]?.text}»</p>
                  ) : null}
                  <ol className="flex max-h-56 flex-col gap-1 overflow-y-auto pr-1">
                    {settings.lyrics.lines.map((line, index) => (
                      <li
                        key={index}
                        className={cn(
                          "flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px]",
                          syncIndex === index ? "bg-[#7df0c4]/15 text-white" : "bg-white/[0.03] text-white/80"
                        )}
                      >
                        <span className="w-12 shrink-0 tabular-nums text-white/55">{formatSnippetTime(line.start)}</span>
                        <span className="min-w-0 flex-1 truncate">{line.text}</span>
                        <button type="button" aria-label="Раньше на 0,1 с" onClick={() => nudgeLine(index, -0.1)} className="h-8 w-8 shrink-0 rounded-md text-white/60 hover:bg-white/10">
                          −
                        </button>
                        <button type="button" aria-label="Позже на 0,1 с" onClick={() => nudgeLine(index, 0.1)} className="h-8 w-8 shrink-0 rounded-md text-white/60 hover:bg-white/10">
                          +
                        </button>
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <p className="text-[12px] leading-relaxed text-white/55">
                  Вставь текст, затем включи «Разметить нажатиями»: фрагмент заиграет, а ты жмёшь пробел в начале каждой строки. Строка будет заливаться цветом в такт.
                </p>
              )}
            </div>
          ) : null}

          {tab === "text" ? (
            <div className="flex flex-col gap-4">
              {(
                [
                  ["badge", "Плашка сверху"],
                  ["title", "Название"],
                  ["artist", "Артист"]
                ] as Array<["badge" | "title" | "artist", string]>
              ).map(([key, label]) => (
                <label key={key} className="flex flex-col gap-1.5 text-[13px] text-white/75">
                  {label}
                  <input
                    value={settings.text[key]}
                    onChange={(event) => updateText({ [key]: event.target.value })}
                    placeholder={key === "badge" ? sampleBadge() : key === "title" ? "Название трека" : "Имя артиста"}
                    className="h-11 rounded-[10px] border border-white/10 bg-[#11131f] px-3 text-[14px] font-medium text-white placeholder:text-white/35"
                  />
                </label>
              ))}
              <div className="flex flex-col gap-2">
                <span className="text-[13px] text-white/75">Призыв</span>
                <div className="flex flex-wrap gap-1.5">
                  {CTA_PRESETS.map((preset) => (
                    <Chip key={preset} active={settings.text.cta === preset} onClick={() => updateText({ cta: preset })}>
                      {preset}
                    </Chip>
                  ))}
                </div>
                <input
                  aria-label="Свой призыв"
                  value={settings.text.cta}
                  onChange={(event) => updateText({ cta: event.target.value })}
                  className="h-11 rounded-[10px] border border-white/10 bg-[#11131f] px-3 text-[14px] font-medium text-white"
                />
              </div>
              <Toggle label="Смарт-линк в кадре" hint={settings.text.link || "Подставится из релиза"} checked={settings.showLink} onChange={(value) => updateSettings({ showLink: value })} />
              {settings.showLink ? (
                <input
                  aria-label="Ссылка в кадре"
                  value={settings.text.link}
                  onChange={(event) => updateText({ link: event.target.value })}
                  placeholder="icecreammusic.net/l/твой-релиз"
                  className="h-11 rounded-[10px] border border-white/10 bg-[#11131f] px-3 font-mono text-[13px] text-white placeholder:text-white/35"
                />
              ) : null}
              <Toggle label="Финальная карточка" hint="Последние 2 секунды: обложка, призыв и ссылка" checked={settings.endCard} onChange={(value) => updateSettings({ endCard: value })} />
              <div className="flex flex-col gap-2">
                <span className="text-[13px] text-white/75">Анимация текста</span>
                <div className="flex flex-wrap gap-1.5">
                  {TEXT_ANIMATIONS.map((option) => (
                    <Chip key={option.id} active={settings.textAnimation === option.id} onClick={() => updateSettings({ textAnimation: option.id })}>
                      {option.label}
                    </Chip>
                  ))}
                </div>
              </div>
              <Toggle
                label="Убрать вотермарку"
                hint={canRemoveWatermark ? "Доступно в твоём тарифе" : "Доступно в PRO"}
                locked={!canRemoveWatermark}
                checked={!settings.watermark}
                onChange={(value) => {
                  if (!canRemoveWatermark) {
                    window.location.href = "/dashboard/subscription";
                    return;
                  }
                  updateSettings({ watermark: !value });
                }}
              />
            </div>
          ) : null}
        </aside>
      </div>

      <section aria-label="Экспорт" className={cn(card, "flex flex-col gap-4")}>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-[20px] font-bold">Экспорт</h2>
            <p className="text-[13px] text-white/65">MP4 · H.264 + AAC. Отметь форматы — соберём все за один раз.</p>
          </div>
          <Link href="/dashboard/video-snippets?editor=classic" className="text-[13px] font-medium text-[#b3a6ff] hover:text-[#d6ceff]">
            Классический редактор →
          </Link>
        </div>
        <StudioExport
          settings={settings}
          assets={assets}
          audioBuffer={resolvedAudioBuffer}
          clipStart={segment.startTime}
          clipDuration={clipDuration}
          trackDuration={trackDuration}
          dropTrackTime={dropTrackTime}
          fileBase={fileBase}
          smartLinkUrl={source?.smartLinkUrl ?? null}
          releaseId={source?.releaseId ?? null}
          disabledReason={exportBlocker}
          notice={exportNotice}
        />
      </section>

      <section aria-label="Share Kit" className={cn(card, "flex flex-col gap-4")}>
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-[20px] font-bold">Share Kit</h2>
          <p className="text-[13px] text-white/65">Всё для дня релиза одной кнопкой: ролики, видеообложка для Spotify, картинки и готовые подписи — одним архивом.</p>
        </div>
        <StudioShareKit
          settings={settings}
          assets={assets}
          audioBuffer={resolvedAudioBuffer}
          clipStart={segment.startTime}
          clipDuration={clipDuration}
          trackDuration={trackDuration}
          dropTrackTime={dropTrackTime}
          fileBase={fileBase}
          smartLinkUrl={source?.smartLinkUrl ?? null}
          releaseDate={source?.releaseDate ?? null}
          disabledReason={exportBlocker}
        />
      </section>

      {isNarrow ? (
        <div
          aria-hidden={!showMiniPreview}
          className={cn(
            "fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-3 z-40 origin-bottom-right transition-[opacity,transform] duration-200 ease-out",
            showMiniPreview ? "translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-2 scale-95 opacity-0"
          )}
        >
          <button
            type="button"
            onClick={() => void togglePlay()}
            aria-label={isPlaying ? "Пауза" : "Воспроизвести фрагмент"}
            className="relative block active:scale-[0.97] transition-transform duration-150"
          >
            <StudioPreview
              format={format}
              settings={settings}
              assets={assets}
              clipStart={segment.startTime}
              clipDuration={clipDuration}
              trackDuration={trackDuration}
              dropTrackTime={dropTrackTime}
              isPlaying={isPlaying}
              analysisRef={analysisRef}
              showSafeZones={false}
              scale={0.16}
              active={showMiniPreview}
              label="Маленькое превью"
              className={cn("rounded-[14px] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]", format === "wide" ? "w-[168px]" : format === "square" ? "w-[112px]" : "w-[92px]")}
            />
            <span className="absolute bottom-1.5 left-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur">
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

import { clamp, DISPLAY_FONT, fitFontSize, fitWrapped, type SceneContext, smoothstep, wrapLines } from "./draw-utils";
import type { LyricLine } from "./types";

const LAST_LINE_SECONDS = 4;
const FADE_SECONDS = 0.25;

interface ActiveLine {
  line: LyricLine;
  next: LyricLine | null;
  previous: LyricLine | null;
  /** 0..1 through the line. */
  progress: number;
  /** Fades the line in at its start and out at its end. */
  presence: number;
}

/** The line being sung at this moment of the track, if any. */
export function activeLyricLine(lines: LyricLine[], trackTime: number): ActiveLine | null {
  const sorted = lines.filter((line) => line.text.trim()).slice().sort((a, b) => a.start - b.start);
  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const line = sorted[index];
    if (trackTime < line.start) continue;
    const next = sorted[index + 1] ?? null;
    const end = next ? next.start : line.start + LAST_LINE_SECONDS;
    if (trackTime >= end) return null;
    const duration = Math.max(0.2, end - line.start);
    return {
      line,
      next,
      previous: sorted[index - 1] ?? null,
      progress: clamp((trackTime - line.start) / duration, 0, 1),
      presence: Math.min(smoothstep(line.start, line.start + FADE_SECONDS, trackTime), 1 - smoothstep(end - FADE_SECONDS, end, trackTime))
    };
  }
  return null;
}

export function karaokeActive(settings: SceneContext["settings"]) {
  return settings.lyrics.mode === "karaoke" && settings.lyrics.lines.some((line) => line.text.trim());
}

/**
 * Where the karaoke strip goes and how the template is squeezed to make room for it.
 * The strip stays put for the whole clip, so the layout never jumps between lines.
 * In 9:16 it lives inside the area the TikTok/Reels interface leaves free.
 */
export function karaokeLayout(scene: Pick<SceneContext, "width" | "height" | "unit" | "settings">, overlayY: number | null, ink: boolean) {
  const { height, unit, settings } = scene;
  const top = settings.lyrics.position === "top";
  if (overlayY !== null) {
    return { band: { centerY: overlayY, height: unit * 0.22, ink }, map: null };
  }
  const tall = height > scene.width * 1.4;
  if (tall) {
    const safeTop = height * 0.11;
    const bandHeight = height * 0.11;
    if (top) {
      return { band: { centerY: safeTop + bandHeight / 2, height: bandHeight, ink }, map: { from: [safeTop, height * 0.86], to: [safeTop + bandHeight + height * 0.01, height * 0.86] } };
    }
    const bandBottom = height * 0.81;
    return { band: { centerY: bandBottom - bandHeight / 2, height: bandHeight, ink }, map: { from: [safeTop, height * 0.86], to: [safeTop, bandBottom - bandHeight - height * 0.01] } };
  }
  const bandHeight = unit * 0.2;
  if (top) {
    const bandTop = unit * 0.04;
    return { band: { centerY: bandTop + bandHeight / 2, height: bandHeight, ink }, map: { from: [height * 0.04, height * 0.92], to: [bandTop + bandHeight + unit * 0.01, height * 0.92] } };
  }
  const bandBottom = height - unit * 0.075;
  return { band: { centerY: bandBottom - bandHeight / 2, height: bandHeight, ink }, map: { from: [height * 0.04, height * 0.92], to: [height * 0.04, bandBottom - bandHeight - unit * 0.01] } };
}

/** Karaoke: the current line (up to two rows) fills with colour as it is sung, the next one waits below. */
export function drawKaraoke(scene: SceneContext) {
  const { ctx, width, unit, settings, frame } = scene;
  const band = scene.lyricsBand;
  if (!band) return;
  const active = activeLyricLine(settings.lyrics.lines, frame.trackTime);
  if (!active) return;
  const maxWidth = width * 0.84;
  const start = Math.min(unit * 0.064, band.height * 0.3);
  const { size, lines } = fitWrapped(ctx, active.line.text, maxWidth, start, 2, 800, DISPLAY_FONT, start * 0.55);
  const lineHeight = size * 1.14;
  const nextSize = size * 0.6;
  const showNext = Boolean(active.next) && lines.length === 1;
  const blockHeight = lineHeight * lines.length + (showNext ? nextSize * 1.5 : 0);
  const firstY = band.centerY - blockHeight / 2 + lineHeight / 2;
  const lift = (1 - active.presence) * unit * 0.02;

  ctx.save();
  if (!band.ink) {
    // A soft wash keeps the line readable over bright live backgrounds.
    const wash = ctx.createLinearGradient(0, band.centerY - band.height / 2, 0, band.centerY + band.height / 2);
    wash.addColorStop(0, "rgba(0,0,0,0)");
    wash.addColorStop(0.5, "rgba(0,0,0,0.32)");
    wash.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = wash;
    ctx.fillRect(0, band.centerY - band.height / 2, width, band.height);
  }
  ctx.globalAlpha *= active.presence;
  ctx.font = `800 ${size}px ${DISPLAY_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const widths = lines.map((line) => ctx.measureText(line).width);
  const total = widths.reduce((sum, value) => sum + value, 0) || 1;
  let sung = active.progress * total;
  lines.forEach((line, index) => {
    const y = firstY + index * lineHeight + lift;
    const lineWidth = widths[index];
    const left = width / 2 - lineWidth / 2;
    const fill = clamp(sung / Math.max(1, lineWidth), 0, 1);
    sung -= lineWidth;
    if (!band.ink) {
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = size * 0.3;
    }
    ctx.fillStyle = band.ink ? "rgba(17,17,17,0.28)" : "rgba(255,255,255,0.38)";
    ctx.fillText(line, width / 2, y);
    ctx.shadowColor = "transparent";
    if (fill <= 0) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left - size * 0.2, y - size, lineWidth * fill + size * 0.2, size * 2);
    ctx.clip();
    if (!band.ink) {
      ctx.shadowColor = settings.palette[0];
      ctx.shadowBlur = size * (0.45 + frame.audio.bass * 0.5);
    }
    ctx.fillStyle = band.ink ? "#111111" : "#ffffff";
    ctx.fillText(line, width / 2, y);
    ctx.restore();
  });

  if (showNext && active.next) {
    const fitted = fitWrapped(ctx, active.next.text, maxWidth, nextSize, 1, 600, DISPLAY_FONT, nextSize * 0.6);
    ctx.font = `600 ${fitted.size}px ${DISPLAY_FONT}`;
    ctx.fillStyle = band.ink ? "rgba(17,17,17,0.45)" : "rgba(255,255,255,0.5)";
    ctx.fillText(fitted.lines[0] ?? "", width / 2, firstY + lineHeight * 0.5 + nextSize * 0.95 + lift);
  }
  ctx.restore();
}

/** Background lyrics: the current line set huge and faint behind the template. */
export function drawBackgroundLyrics(scene: SceneContext) {
  const { ctx, width, height, unit, settings, frame } = scene;
  const active = activeLyricLine(settings.lyrics.lines, frame.trackTime);
  if (!active) return;
  const text = active.line.text.toUpperCase();
  const maxWidth = width * 0.9;
  ctx.save();
  ctx.font = `800 ${unit * 0.16}px ${DISPLAY_FONT}`;
  const lines = wrapLines(ctx, text, maxWidth, 4);
  const widest = lines.reduce((a, b) => (ctx.measureText(a).width > ctx.measureText(b).width ? a : b), "");
  const size = fitFontSize(ctx, widest, maxWidth, unit * 0.16, 800, DISPLAY_FONT);
  const lineHeight = size * 0.92;
  const top = height / 2 - (lineHeight * lines.length) / 2 + lineHeight * 0.75;
  ctx.font = `800 ${size}px ${DISPLAY_FONT}`;
  ctx.textAlign = "center";
  ctx.globalAlpha = 0.28 * active.presence + frame.audio.kick * 0.06;
  ctx.fillStyle = "#ffffff";
  lines.forEach((line, index) => {
    const drift = (active.progress - 0.5) * unit * 0.04 * (index % 2 === 0 ? 1 : -1);
    ctx.fillText(line, width / 2 + drift, top + index * lineHeight);
  });
  ctx.restore();
}

/** Spreads lines evenly over the clip — a quick start before tap-syncing. */
export function distributeLyrics(texts: string[], clipStart: number, clipDuration: number): LyricLine[] {
  const usable = texts.map((text) => text.trim()).filter(Boolean);
  if (!usable.length) return [];
  const step = clipDuration / usable.length;
  return usable.map((text, index) => ({ text, start: Math.round((clipStart + index * step) * 100) / 100 }));
}

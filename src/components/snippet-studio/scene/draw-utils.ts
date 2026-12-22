import type { SceneAssets, SceneFrame, SceneSettings } from "./types";

export const DISPLAY_FONT = '"Space Grotesk", "Inter", system-ui, sans-serif';
export const BODY_FONT = '"Inter", system-ui, sans-serif';
export const MONO_FONT = 'ui-monospace, "SFMono-Regular", Menlo, monospace';

export type Ctx = CanvasRenderingContext2D;

/** Everything a template needs for one frame. */
export interface SceneContext {
  ctx: Ctx;
  width: number;
  height: number;
  /** min(width, height) — templates size things in these units so every format scales. */
  unit: number;
  isWide: boolean;
  settings: SceneSettings;
  frame: SceneFrame;
  assets: SceneAssets;
  /** 0..1 envelope right after the drop, already gated by the drop-hit switch. */
  drop: number;
  /** Cover scale factor driven by bass and the bass-pulse setting. */
  pulse: number;
  /** Pixels the whole text block is moved by the user (layout → text position). */
  textShift: number;
  cache: Map<string, HTMLCanvasElement>;
  /** Strip reserved for karaoke lines (the template is laid out around it), or null. */
  lyricsBand?: { centerY: number; height: number; ink: boolean } | null;
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function smoothstep(edge0: number, edge1: number, value: number) {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Deterministic pseudo-random in 0..1. */
export function hash(seed: number) {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((char) => char + char).join("") : clean.padEnd(6, "0");
  const number = Number.parseInt(full.slice(0, 6), 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}

export function rgba(hex: string, alpha: number) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1)})`;
}

export function mix(hexA: string, hexB: string, amount: number) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const channel = (index: number) => Math.round(a[index] + (b[index] - a[index]) * amount);
  return `rgb(${channel(0)},${channel(1)},${channel(2)})`;
}

export function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function sourceSize(image: CanvasImageSource) {
  if (typeof HTMLImageElement !== "undefined" && image instanceof HTMLImageElement) {
    return { width: image.naturalWidth || image.width, height: image.naturalHeight || image.height };
  }
  const sized = image as { width: number; height: number };
  return { width: sized.width, height: sized.height };
}

/** object-fit: cover into the given rect (no clipping — callers clip when needed). */
export function drawImageCover(ctx: Ctx, image: CanvasImageSource, x: number, y: number, width: number, height: number) {
  const { width: sourceWidth, height: sourceHeight } = sourceSize(image);
  if (!sourceWidth || !sourceHeight) return;
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  ctx.drawImage(image, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight);
}

export function roundRectPath(ctx: Ctx, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/** Cover art (or a palette placeholder) in a rounded square. */
export function drawCover(
  scene: SceneContext,
  x: number,
  y: number,
  size: number,
  options: { radius?: number; tone?: CoverTone; glow?: number; shadow?: boolean; height?: number } = {}
) {
  const { ctx, assets, settings } = scene;
  const height = options.height ?? size;
  const radius = options.radius ?? size * 0.05;
  ctx.save();
  if (options.shadow !== false) {
    ctx.shadowColor = options.glow ? rgba(settings.palette[0], 0.55 + options.glow * 0.4) : "rgba(0,0,0,0.45)";
    ctx.shadowBlur = scene.unit * (0.05 + (options.glow ?? 0) * 0.09);
    ctx.shadowOffsetY = options.glow ? 0 : scene.unit * 0.02;
    roundRectPath(ctx, x, y, size, height, radius);
    ctx.fillStyle = settings.palette[3];
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, x, y, size, height, radius);
  ctx.clip();
  if (assets.cover) {
    const picture = options.tone ? tonedCover(scene, options.tone) ?? assets.cover : assets.cover;
    // Ken Burns: the picture slowly pushes in inside a steady frame.
    const drift = settings.fx.kenBurns && !scene.frame.still ? 1 + 0.1 * clamp(scene.frame.time / Math.max(1, scene.frame.clipDuration), 0, 1) : 1;
    ctx.translate(x + size / 2, y + height / 2);
    ctx.scale(drift, drift);
    drawImageCover(ctx, picture, -size / 2, -height / 2, size, height);
  } else {
    drawCoverPlaceholder(ctx, settings.palette, x, y, size, height);
  }
  ctx.restore();
}

export function drawCoverPlaceholder(ctx: Ctx, palette: string[], x: number, y: number, width: number, height: number) {
  const gradient = ctx.createLinearGradient(x, y, x + width, y + height);
  gradient.addColorStop(0, palette[0]);
  gradient.addColorStop(1, palette[3]);
  ctx.fillStyle = gradient;
  ctx.fillRect(x, y, width, height);
  const glow = ctx.createRadialGradient(x + width * 0.3, y + height * 0.3, 0, x + width * 0.3, y + height * 0.3, width * 0.6);
  glow.addColorStop(0, rgba(palette[1], 0.85));
  glow.addColorStop(1, rgba(palette[1], 0));
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, width, height);
}

/** Largest font size (≤ start) at which the text fits the width. */
export function fitFontSize(ctx: Ctx, text: string, maxWidth: number, startSize: number, weight: number, family: string, minSize = startSize * 0.25) {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size *= 0.94;
  }
  return Math.max(minSize, size);
}

/** Splits text into at most `maxLines` lines that fit `maxWidth` at the current font. */
export function wrapLines(ctx: Ctx, text: string, maxWidth: number, maxLines: number) {
  const words = text.split(/\s+/u).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (!current || ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  // Anything past the limit joins the last line; callers shrink the font to fit it.
  return [...lines.slice(0, maxLines - 1), lines.slice(maxLines - 1).join(" ")];
}

/**
 * Largest size (≤ start) at which the text wraps into at most `maxLines` lines that all fit.
 * Long titles get a second line instead of shrinking to a whisper.
 */
export function fitWrapped(
  ctx: Ctx,
  text: string,
  maxWidth: number,
  startSize: number,
  maxLines: number,
  weight: number,
  family: string,
  minSize = startSize * 0.3,
  /** A title that fits on one line at this share of the size stays on one line. */
  singleLineRatio = 0.5
) {
  // Text is the same from frame to frame: the layout is worked out once and reused.
  const fontsReady = typeof document !== "undefined" && document.fonts ? document.fonts.status : "loaded";
  const cacheKey = `${fontsReady}|${weight}|${family}|${maxWidth.toFixed(1)}|${startSize.toFixed(2)}|${maxLines}|${minSize.toFixed(2)}|${singleLineRatio}|${text}`;
  const cached = wrapCache.get(cacheKey);
  if (cached) return cached;
  const result = computeWrapped(ctx, text, maxWidth, startSize, maxLines, weight, family, minSize, singleLineRatio);
  if (wrapCache.size > 400) wrapCache.clear();
  wrapCache.set(cacheKey, result);
  return result;
}

const wrapCache = new Map<string, { size: number; lines: string[] }>();

function computeWrapped(ctx: Ctx, text: string, maxWidth: number, startSize: number, maxLines: number, weight: number, family: string, minSize: number, singleLineRatio: number) {
  if (maxLines > 1 && singleLineRatio < 1) {
    const single = fitFontSize(ctx, text, maxWidth, startSize, weight, family, minSize);
    ctx.font = `${weight} ${single}px ${family}`;
    if (single >= startSize * singleLineRatio && ctx.measureText(text).width <= maxWidth) return { size: single, lines: [text] };
  }
  let size = startSize;
  for (;;) {
    ctx.font = `${weight} ${size}px ${family}`;
    const lines = balancedLines(ctx, text, maxWidth, maxLines);
    const fits = lines.every((line) => ctx.measureText(line).width <= maxWidth);
    if (fits || size <= minSize) return { size, lines };
    size = Math.max(minSize, size * 0.95);
  }
}

function lineCount(ctx: Ctx, words: string[], maxWidth: number) {
  let count = 0;
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (!current || ctx.measureText(next).width <= maxWidth) current = next;
    else {
      count += 1;
      current = word;
    }
  }
  return count + (current ? 1 : 0);
}

/** Greedy wrap, then the narrowest width that keeps the same line count: lines come out even, not long-then-short. */
function balancedLines(ctx: Ctx, text: string, maxWidth: number, maxLines: number) {
  const words = text.split(/\s+/u).filter(Boolean);
  const target = Math.min(maxLines, lineCount(ctx, words, maxWidth));
  if (target <= 1) return wrapLines(ctx, text, maxWidth, maxLines);
  let low = maxWidth * 0.4;
  let high = maxWidth;
  for (let step = 0; step < 12; step += 1) {
    const middle = (low + high) / 2;
    if (lineCount(ctx, words, middle) <= target) high = middle;
    else low = middle;
  }
  return wrapLines(ctx, text, high, maxLines);
}

/** Entrance animation and bass reaction for text, per the text-animation setting. */
export function textMotion(scene: SceneContext, delay = 0) {
  const { settings, frame } = scene;
  const appear = frame.still ? 1 : smoothstep(0.15 + delay, 0.85 + delay, frame.time);
  switch (settings.textAnimation) {
    case "static":
      return { alpha: 1, offsetY: 0, scale: 1 };
    case "kinetic":
      return { alpha: appear, offsetY: (1 - appear) * scene.unit * 0.06, scale: 1 + frame.audio.kick * 0.06 };
    case "bass":
      return { alpha: 1, offsetY: 0, scale: 1 + frame.audio.bass * 0.05 };
    case "fade":
    default:
      return { alpha: appear, offsetY: (1 - appear) * scene.unit * 0.03, scale: 1 };
  }
}

/** Draws centred (or left-aligned) text with the text motion applied. */
export function drawText(
  scene: SceneContext,
  text: string,
  x: number,
  y: number,
  options: {
    size: number;
    weight?: number;
    family?: string;
    color?: string;
    align?: CanvasTextAlign;
    delay?: number;
    letterSpacing?: number;
    stroke?: string;
    strokeWidth?: number;
    shadow?: boolean;
    /** Defaults to the free room between the anchor and the frame edge. */
    maxWidth?: number;
  }
) {
  if (!text) return;
  const { ctx } = scene;
  const motion = textMotion(scene, options.delay ?? 0);
  const align = options.align ?? "center";
  const weight = options.weight ?? 700;
  const family = options.family ?? DISPLAY_FONT;
  // Never let a line run off the frame: shrink it to the room it has from its anchor.
  const margin = scene.unit * 0.06;
  const room =
    options.maxWidth ??
    (align === "center" ? Math.min(x, scene.width - x) * 2 - margin * 2 : align === "right" || align === "end" ? x - margin : scene.width - x - margin);
  const available = Math.max(room, scene.unit * 0.1);
  let size = options.size;
  // Letter spacing widens the line, so it is part of the measurement.
  const spacingRatio = options.letterSpacing ? options.letterSpacing / options.size : 0;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    ctx.font = `${weight} ${size}px ${family}`;
    const measured = ctx.measureText(text).width + spacingRatio * size * Math.max(0, text.length - 1);
    if (measured <= available || size <= options.size * 0.25) break;
    size *= 0.95;
  }
  ctx.save();
  ctx.globalAlpha *= motion.alpha;
  ctx.translate(x, y + motion.offsetY + scene.textShift);
  ctx.scale(motion.scale, motion.scale);
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  if (options.letterSpacing) {
    (ctx as Ctx & { letterSpacing?: string }).letterSpacing = `${options.letterSpacing * (size / options.size)}px`;
  }
  if (options.shadow) {
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = size * 0.4;
  }
  if (options.stroke) {
    ctx.lineWidth = options.strokeWidth ?? Math.max(1, size * 0.035);
    ctx.strokeStyle = options.stroke;
    ctx.lineJoin = "round";
    ctx.strokeText(text, 0, 0);
  }
  if (options.color) {
    ctx.fillStyle = options.color;
    ctx.fillText(text, 0, 0);
  }
  ctx.restore();
}

/** A rounded pill with centred label; returns its height. */
export function drawPill(
  scene: SceneContext,
  text: string,
  centerX: number,
  y: number,
  options: { size: number; background: string; color: string; border?: string; delay?: number; align?: "center" | "left" }
) {
  if (!text) return 0;
  const { ctx } = scene;
  const motion = textMotion(scene, options.delay ?? 0);
  ctx.save();
  ctx.globalAlpha *= motion.alpha;
  const maxPillWidth = scene.width - scene.unit * 0.12;
  const fontSize = fitFontSize(ctx, text, maxPillWidth - options.size * 2.2, options.size, 600, BODY_FONT);
  ctx.font = `600 ${fontSize}px ${BODY_FONT}`;
  const paddingX = options.size * 1.1;
  const height = options.size * 2.4;
  const width = ctx.measureText(text).width + paddingX * 2;
  const x = options.align === "left" ? centerX : centerX - width / 2;
  const top = y + motion.offsetY + scene.textShift;
  roundRectPath(ctx, x, top, width, height, height / 2);
  ctx.fillStyle = options.background;
  ctx.fill();
  if (options.border) {
    ctx.lineWidth = Math.max(1.5, options.size * 0.08);
    ctx.strokeStyle = options.border;
    ctx.stroke();
  }
  ctx.fillStyle = options.color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + width / 2, top + height / 2 + fontSize * 0.04);
  ctx.restore();
  return height;
}

/** Spectrum in a rect. `bars` grow from the bottom edge; `line` and `dots` sit on the centre line. */
export function drawSpectrum(
  scene: SceneContext,
  x: number,
  y: number,
  width: number,
  height: number,
  options: { color: string; style?: SceneSettings["spectrum"]; mirror?: boolean; alpha?: number }
) {
  const style = options.style ?? scene.settings.spectrum;
  if (style === "off") return;
  const { ctx } = scene;
  const bands = scene.frame.audio.spectrum;
  // Silence (paused preview, quiet intro) would leave a flat dotted line — draw nothing instead.
  if (!bands.some((value) => value > 0.03)) return;
  const count = options.mirror ? bands.length * 2 : bands.length;
  const valueAt = (index: number) => {
    const band = options.mirror ? Math.abs(index - bands.length + 0.5) - 0.5 : index;
    return clamp(bands[Math.round(band)] ?? 0, 0, 1);
  };
  ctx.save();
  ctx.translate(0, scene.textShift);
  ctx.globalAlpha *= options.alpha ?? 0.92;
  ctx.fillStyle = options.color;
  ctx.strokeStyle = options.color;
  const step = width / count;
  if (style === "bars") {
    const barWidth = step * 0.58;
    for (let index = 0; index < count; index += 1) {
      const value = Math.pow(valueAt(index), 1.4);
      const barHeight = Math.max(height * 0.06, value * height);
      roundRectPath(ctx, x + index * step + (step - barWidth) / 2, y + height - barHeight, barWidth, barHeight, barWidth / 2);
      ctx.fill();
    }
  } else if (style === "dots") {
    for (let index = 0; index < count; index += 1) {
      const value = Math.pow(valueAt(index), 1.3);
      const radius = step * (0.16 + value * 0.32);
      ctx.beginPath();
      ctx.arc(x + index * step + step / 2, y + height / 2 - (value - 0.3) * height * 0.35, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.lineWidth = Math.max(2, scene.unit * 0.005);
    ctx.lineJoin = "round";
    ctx.beginPath();
    for (let index = 0; index < count; index += 1) {
      const value = Math.pow(valueAt(index), 1.3) * (index % 2 === 0 ? 1 : -1);
      const pointX = x + index * step + step / 2;
      const pointY = y + height / 2 - value * height * 0.48;
      if (index === 0) ctx.moveTo(pointX, pointY);
      else ctx.lineTo(pointX, pointY);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Colour treatment of the cover, done in pixels so it looks the same in every browser (Safari ignores ctx.filter). */
export interface CoverTone {
  grayscale?: number;
  sepia?: number;
  contrast?: number;
  saturate?: number;
}

export function tonedCover(scene: SceneContext, tone: CoverTone) {
  const key = `tone:${tone.grayscale ?? 0}:${tone.sepia ?? 0}:${tone.contrast ?? 1}:${tone.saturate ?? 1}`;
  return cachedCanvas(scene, key, () => {
    const cover = scene.assets.cover;
    if (!cover) return null;
    const { width: sourceWidth, height: sourceHeight } = sourceSize(cover);
    if (!sourceWidth || !sourceHeight) return null;
    const scale = Math.min(1, 1024 / Math.max(sourceWidth, sourceHeight));
    const canvas = createCanvas(sourceWidth * scale, sourceHeight * scale);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(cover, 0, 0, canvas.width, canvas.height);
    try {
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const data = image.data;
      const gray = clamp(tone.grayscale ?? 0, 0, 1);
      const sepia = clamp(tone.sepia ?? 0, 0, 1);
      const contrast = tone.contrast ?? 1;
      const saturate = tone.saturate ?? 1;
      for (let index = 0; index < data.length; index += 4) {
        let r = data[index];
        let g = data[index + 1];
        let b = data[index + 2];
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (saturate !== 1) {
          r = luma + (r - luma) * saturate;
          g = luma + (g - luma) * saturate;
          b = luma + (b - luma) * saturate;
        }
        if (gray) {
          r += (luma - r) * gray;
          g += (luma - g) * gray;
          b += (luma - b) * gray;
        }
        if (sepia) {
          const sr = 0.393 * r + 0.769 * g + 0.189 * b;
          const sg = 0.349 * r + 0.686 * g + 0.168 * b;
          const sb = 0.272 * r + 0.534 * g + 0.131 * b;
          r += (sr - r) * sepia;
          g += (sg - g) * sepia;
          b += (sb - b) * sepia;
        }
        if (contrast !== 1) {
          r = (r - 128) * contrast + 128;
          g = (g - 128) * contrast + 128;
          b = (b - 128) * contrast + 128;
        }
        data[index] = r;
        data[index + 1] = g;
        data[index + 2] = b;
      }
      context.putImageData(image, 0, 0);
    } catch {
      return null;
    }
    return canvas;
  });
}

export function formatClock(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

/** Cached derivative of the cover (grayscale, duotone…); rebuilt when the cover or key changes. */
export function cachedCanvas(scene: SceneContext, key: string, build: () => HTMLCanvasElement | null) {
  const fullKey = `${scene.assets.coverKey}|${key}`;
  const existing = scene.cache.get(fullKey);
  if (existing) return existing;
  const created = build();
  if (created) {
    for (const cachedKey of scene.cache.keys()) {
      if (cachedKey.endsWith(`|${key}`)) scene.cache.delete(cachedKey);
    }
    scene.cache.set(fullKey, created);
  }
  return created;
}

/**
 * Idle motion: a slow float and sway that keeps the frame alive between beats.
 * Driven by time only, so it also plays in the paused preview.
 */
export function idleFloat(scene: SceneContext, seed = 0) {
  const amount = scene.settings.motion;
  const time = scene.frame.time + seed * 2.3;
  return {
    x: Math.sin(time * 0.53 + seed) * scene.unit * 0.008 * amount,
    y: Math.sin(time * 0.81 + seed * 1.7) * scene.unit * 0.014 * amount,
    rotation: Math.sin(time * 0.47 + seed * 0.9) * 0.025 * amount
  };
}

/**
 * Moves and scales the template's main visual (cover, record, phone, orb) around its
 * centre: the user's layout size and offset, the idle float and a small kick bump.
 * Call inside ctx.save()/restore() before drawing the visual.
 */
export function applyHero(scene: SceneContext, centerX: number, centerY: number, seed = 0, options: { float?: boolean } = {}) {
  const { ctx, settings, height, frame } = scene;
  const float = options.float === false ? { x: 0, y: 0, rotation: 0 } : idleFloat(scene, seed);
  const scale = settings.layout.coverScale * (1 + frame.audio.kick * settings.motion * 0.015);
  ctx.translate(centerX + float.x, centerY + float.y + settings.layout.coverShiftY * height);
  ctx.rotate(float.rotation);
  ctx.scale(scale, scale);
  ctx.translate(-centerX, -centerY);
}

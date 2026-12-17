"use client";

import type { PassportData } from "@/lib/legacy/passport";
import { RARITY_STYLES } from "@/lib/legacy/rarity";
import type { AchievementCard } from "@/lib/legacy/view";
import { passportAvatarUrl, passportInitials, passportMetrics, PASSPORT_THEMES } from "./passport-card";

export const PASSPORT_FORMATS = {
  square: { width: 1080, height: 1080, label: "Квадрат · 1080 × 1080" },
  portrait: { width: 1080, height: 1920, label: "Вертикальный · 1080 × 1920" },
  landscape: { width: 1200, height: 630, label: "Горизонтальный · 1200 × 630" }
} as const;

export type PassportFormat = keyof typeof PASSPORT_FORMATS;

function withImage(source: string, remote = false): Promise<HTMLImageElement | null> {
  const image = new Image();
  if (remote) {
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
  }
  image.src = source;
  const decoded = image.decode().then(() => image).catch(() => null);
  if (!remote) return decoded;
  // A slow external avatar should never delay exporting the user's own card.
  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => resolve(null), 1500);
    void decoded.then((result) => {
      window.clearTimeout(timeout);
      resolve(result);
    });
  });
}

async function drawEmblem(ctx: CanvasRenderingContext2D, node: SVGElement | null, x: number, y: number, size: number) {
  if (!node) return;
  const svg = node.cloneNode(true) as SVGElement;
  svg.querySelectorAll("animate, animateTransform").forEach((animation) => animation.remove());
  svg.setAttribute("width", "256");
  svg.setAttribute("height", "256");
  const source = new XMLSerializer().serializeToString(svg);
  const objectUrl = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = await withImage(objectUrl);
    if (image) ctx.drawImage(image, x, y, size, size);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, color: string, available: number, weight = 600) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  let label = value;
  if (ctx.measureText(label).width > available) {
    const characters = Array.from(value);
    while (characters.length > 1 && ctx.measureText(`${characters.join("")}…`).width > available) characters.pop();
    label = `${characters.join("")}…`;
  }
  ctx.fillText(label, x, y);
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

async function drawAvatar(ctx: CanvasRenderingContext2D, data: PassportData, x: number, y: number, size: number) {
  const url = passportAvatarUrl(data.avatar);
  const image = url ? await withImage(url, true) : null;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#ffffff22";
  ctx.fillRect(x, y, size, size);
  if (image) {
    const sourceSize = Math.min(image.naturalWidth, image.naturalHeight);
    ctx.drawImage(image, (image.naturalWidth - sourceSize) / 2, (image.naturalHeight - sourceSize) / 2, sourceSize, sourceSize, x, y, size, size);
  } else {
    ctx.textAlign = "center";
    text(ctx, passportInitials(data.name), x + size / 2, y + size * .63, size * .38, "#fff", size * .85, 800);
  }
  ctx.restore();
}

export async function sharePassport(data: PassportData, format: PassportFormat, preview: HTMLElement) {
  const { width, height } = PASSPORT_FORMATS[format];
  const landscape = format === "landscape";
  const portrait = format === "portrait";
  const pad = landscape ? 52 : 68;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Браузер не смог создать изображение.");

  const colors = PASSPORT_THEMES[data.theme] ?? PASSPORT_THEMES.classic;
  const gradient = ctx.createRadialGradient(width * .86, height * .08, 12, width * .86, height * .08, width * .94);
  gradient.addColorStop(0, colors.peak);
  gradient.addColorStop(1, colors.base);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#ffffff16";
  ctx.lineWidth = 2;
  for (let radius = 70; radius < width * .45; radius += 28) {
    ctx.beginPath();
    ctx.arc(width * .9, height * .04, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = "#ffffff38";
  roundedRect(ctx, 22, 22, width - 44, height - 44, 25);
  ctx.stroke();

  const headY = portrait ? 136 : 90;
  const avatarSize = landscape ? 76 : portrait ? 124 : 102;
  const headWidth = landscape ? 510 : width - pad * 2;
  const badgeSize = landscape ? 60 : portrait ? 123 : 86;
  text(ctx, "ICECREAMMUSIC LEGACY", pad, headY, landscape ? 19 : 23, colors.accent, headWidth, 800);
  const avatarPromise = drawAvatar(ctx, data, pad, headY + 28, avatarSize);
  const nameX = pad + avatarSize + 22;
  const nameLimit = headWidth - avatarSize - (data.level ? badgeSize : 0) - 42;
  text(ctx, data.name, nameX, headY + (landscape ? 66 : 87), landscape ? 41 : 60, "#fff", nameLimit, 800);
  if (data.levelTitle) text(ctx, `Уровень ${data.level} · ${data.levelTitle}`, nameX, headY + (landscape ? 94 : 124), landscape ? 21 : 26, colors.accent, nameLimit);
  const levelPromise = drawEmblem(ctx, preview.querySelector("[data-passport-level] svg"), pad + headWidth - badgeSize, headY + 30, badgeSize);
  if (data.specialties?.length) text(ctx, data.specialties.join(" · "), pad, headY + (landscape ? 140 : 190), landscape ? 17 : 23, "#e5dcee", headWidth);

  const items = passportMetrics(data);
  const metricsX = landscape ? 640 : pad;
  const metricsY = landscape ? 82 : portrait ? 500 : 323;
  const metricsWidth = width - metricsX - pad;
  const cols = landscape ? 2 : 3;
  const metricGap = landscape ? 10 : 14;
  const metricHeight = landscape ? 66 : portrait ? 146 : 80;
  const cellWidth = (metricsWidth - (cols - 1) * metricGap) / cols;
  items.forEach(({ label, value }, index) => {
    const x = metricsX + (index % cols) * (cellWidth + metricGap);
    const y = metricsY + Math.floor(index / cols) * (metricHeight + metricGap);
    roundedRect(ctx, x, y, cellWidth, metricHeight, 14);
    ctx.fillStyle = "#100f1c80";
    ctx.fill();
    ctx.strokeStyle = "#ffffff24";
    ctx.stroke();
    text(ctx, label, x + 12, y + (portrait ? 60 : 26), landscape ? 15 : 19, "#ded6eb", cellWidth - 24);
    text(ctx, value, x + 12, y + (portrait ? 104 : 54), landscape ? 22 : 25, "#fff", cellWidth - 24, 750);
  });

  const emblems = [...(data.featured ?? [])];
  if (data.rarest && !emblems.some((badge) => badge.id === data.rarest?.id)) emblems.push(data.rarest);
  const emblemsY = landscape ? 285 : portrait ? 1138 : 662;
  const emblemSpace = landscape ? 90 : portrait ? 150 : 152;
  if (emblems.length) {
    text(ctx, "Достижения", pad, emblemsY - 15, landscape ? 17 : 23, colors.accent, headWidth);
  }
  const badges = emblems.map((badge, index) => {
    const x = pad + (index % (landscape ? 5 : 6)) * emblemSpace;
    const y = emblemsY + (landscape ? Math.floor(index / 5) * 112 : 0);
    const node = preview.querySelector<SVGElement>(`[data-passport-badge="${CSS.escape(badge.id)}"] svg`);
    text(ctx, badge.title, x, y + badgeSize + 24, landscape ? 13 : 17, "#fff", emblemSpace - 7);
    return drawEmblem(ctx, node, x, y, badgeSize);
  });
  const progressY = height - (landscape ? 117 : 150);
  if (data.rarest) {
    text(ctx, `Самая редкая награда · ${data.rarest.title}`, pad, height - (landscape ? 75 : 200), landscape ? 15 : 22, colors.accent, headWidth);
  }
  if (data.progress) {
    const progressX = landscape ? metricsX : pad;
    const progressWidth = landscape ? metricsWidth : headWidth;
    const remaining = data.progress.remaining;
    text(ctx, remaining != null ? `До нового уровня · ${remaining.toLocaleString("ru-RU")} XP` : "Максимальный уровень", progressX, progressY, landscape ? 16 : 21, "#e9e1ef", progressWidth);
    ctx.fillStyle = "#ffffff22";
    ctx.fillRect(progressX, progressY + 15, progressWidth, 5);
    ctx.fillStyle = colors.accent;
    ctx.fillRect(progressX, progressY + 15, (data.progress.percent / 100) * progressWidth, 5);
  }
  text(ctx, data.slogan, pad, height - 42, landscape ? 16 : 22, colors.accent, width - pad * 2, 800);

  await Promise.all([avatarPromise, levelPromise, ...badges]);
  return sharePng(canvas, `icecreammusic-legacy-${format}`);
}

export async function shareAchievement(card: AchievementCard, preview: HTMLElement) {
  const node = preview.querySelector<SVGElement>("[data-achievement-export-emblem] svg");
  if (!node || card.private || card.status !== "unlocked") return;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1080;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Браузер не смог создать изображение.");

  const style = RARITY_STYLES[card.rarity];
  const gradient = ctx.createRadialGradient(540, 440, 36, 540, 440, 660);
  gradient.addColorStop(0, style.colors[2]);
  gradient.addColorStop(1, "#100d19");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1080, 1080);
  ctx.strokeStyle = "#ffffff36";
  ctx.lineWidth = 2;
  roundedRect(ctx, 32, 32, 1016, 1016, 45);
  ctx.stroke();
  for (let radius = 155; radius <= 350; radius += 39) {
    ctx.beginPath();
    ctx.arc(540, 455, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  await drawEmblem(ctx, node, 360, 275, 360);
  ctx.textAlign = "center";
  text(ctx, "ICECREAMMUSIC LEGACY", 540, 121, 24, style.colors[0], 900, 800);
  text(ctx, card.title, 540, 780, 70, "#fff", 920, 800);
  text(ctx, `${card.rarityLabel} · +${card.xp.toLocaleString("ru-RU")} XP`, 540, 847, 34, style.colors[0], 920, 650);
  text(ctx, card.categoryLabel, 540, 966, 24, "#e1dae9", 920);
  return sharePng(canvas, `icecreammusic-legacy-${card.id.toLowerCase()}`);
}

async function sharePng(canvas: HTMLCanvasElement, filename: string) {
  const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!image) throw new Error("Не удалось подготовить карточку.");
  const files = [new File([image], `${filename}.png`, { type: image.type })];
  if (navigator.share && navigator.canShare?.({ files })) {
    await navigator.share({ files });
    return "";
  }
  if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
    await navigator.clipboard.write([new ClipboardItem({ [image.type]: image })]);
    return "Карточка скопирована. Вставьте её в чат или публикацию.";
  }
  throw new Error("Браузер не поддерживает отправку изображений.");
}

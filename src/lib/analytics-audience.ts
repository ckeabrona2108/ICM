/**
 * Listener breakdown columns of the distributor's analytics export (Звонко: «Возраст», «Пол»,
 * «Тип устройства», «Операционная система»). Values are stored as stable keys, labels are
 * Russian for the cabinet. "unknown" collects empty cells and «Неизвестно».
 */
export const AUDIENCE_DIMENSIONS = ["age", "gender", "device", "os"] as const;
export type AudienceDimension = (typeof AUDIENCE_DIMENSIONS)[number];

const UNKNOWN_VALUES = new Set(["", "-", "—", "unknown", "неизвестно", "не указано", "n/a", "na", "null"]);
// Звонко пишет и «Остальные», и «Остальное» — это одна группа.
const OTHER_VALUES = new Set(["other", "others", "остальные", "остальное", "прочее", "другое"]);

function clean(value: unknown): string {
  return String(value ?? "")
    .replace(/﻿/gu, "")
    .trim();
}

export function normalizeAudienceValue(dimension: AudienceDimension, raw: unknown): string {
  const text = clean(raw);
  const lower = text.toLowerCase().replace(/ё/gu, "е");
  if (dimension === "gender") {
    if (/^(m|male|man|муж|мужской|мужчины|м)$/u.test(lower)) return "male";
    if (/^(f|female|woman|жен|женский|женщины|ж)$/u.test(lower)) return "female";
    return "unknown";
  }
  if (dimension === "device") {
    if (UNKNOWN_VALUES.has(lower)) return "unknown";
    if (OTHER_VALUES.has(lower)) return "other";
    if (/mobile|phone|смартфон|мобил|телефон/u.test(lower)) return "mobile";
    if (/tablet|планшет/u.test(lower)) return "tablet";
    if (/desktop|computer|pc|пк|компьютер/u.test(lower)) return "desktop";
    if (/tv|телевиз/u.test(lower)) return "tv";
    if (/speaker|колонк|станци/u.test(lower)) return "speaker";
    if (/car|авто/u.test(lower)) return "car";
    return "other";
  }
  if (dimension === "os") {
    if (UNKNOWN_VALUES.has(lower)) return "unknown";
    if (OTHER_VALUES.has(lower)) return "other";
    if (/^ios|iphone|ipad/u.test(lower)) return "iOS";
    if (/android/u.test(lower)) return "Android";
    if (/windows/u.test(lower)) return "Windows";
    if (/mac ?os|osx|os x|macos/u.test(lower)) return "macOS";
    if (/linux/u.test(lower)) return "Linux";
    if (/web|браузер|browser/u.test(lower)) return "web";
    return text.slice(0, 64);
  }
  // age: keep the band as the distributor writes it ("18-24", "<18", "65+").
  if (UNKNOWN_VALUES.has(lower)) return "unknown";
  return text.replace(/\s+/gu, "").replace(/[–—]/gu, "-").slice(0, 64);
}

const DEVICE_LABELS: Record<string, string> = {
  mobile: "Мобильное устройство",
  desktop: "Настольный ПК",
  tablet: "Планшет",
  other: "Остальное",
  unknown: "Неизвестно"
};

/** Devices are shown in four groups, as the distributor shows them: the rest goes to «Остальное». */
export function audienceDisplayValue(dimension: AudienceDimension, value: string): string {
  if (dimension !== "device" || value === "unknown") return value;
  return value === "mobile" || value === "desktop" || value === "tablet" ? value : "other";
}

export function audienceValueLabel(dimension: AudienceDimension, value: string): string {
  if (value === "unknown") return "Неизвестно";
  if (dimension === "gender") return value === "male" ? "Мужчины" : value === "female" ? "Женщины" : "Неизвестно";
  if (dimension === "device") return DEVICE_LABELS[value] ?? value;
  if (dimension === "os") return value === "web" ? "Веб-браузер" : value === "other" ? "Остальные" : value;
  if (value.startsWith("<")) return `до ${value.slice(1)}`;
  return value;
}

/** Age bands in their natural order, unknown last. */
export function compareAgeBands(a: string, b: string): number {
  if (a === "unknown") return 1;
  if (b === "unknown") return -1;
  const start = (value: string) => {
    if (value.startsWith("<")) return -1;
    const match = /\d+/u.exec(value);
    return match ? Number(match[0]) : 999;
  };
  return start(a) - start(b);
}

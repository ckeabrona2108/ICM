/** Splits a total over lines by weight, in kopecks: the lines always add up to the total exactly. */
export function distributeAmount(total: number, lineWeights: number[]): number[] {
  if (lineWeights.length === 0) return [];
  // A damaged number in a stored report counts as zero: the loop below would never end on NaN.
  const weights = lineWeights.map((weight) => (Number.isFinite(weight) ? weight : 0));
  const totalCents = Number.isFinite(total) ? Math.round(total * 100) : 0;
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const exact = weights.map((weight) => (weightSum !== 0 ? (totalCents * weight) / weightSum : totalCents / weights.length));
  const cents = exact.map((value) => Math.round(value));
  let rest = totalCents - cents.reduce((sum, value) => sum + value, 0);
  // The lines rounded furthest the other way take the leftover kopecks, one each.
  const order = exact.map((value, index) => ({ index, gap: value - cents[index] })).sort((a, b) => (rest > 0 ? b.gap - a.gap : a.gap - b.gap));
  for (let step = 0; rest !== 0; step = (step + 1) % order.length) {
    cents[order[step].index] += Math.sign(rest);
    rest -= Math.sign(rest);
  }
  return cents.map((value) => (value === 0 ? 0 : value / 100));
}

/**
 * The lines of a report as the artist must see them: they add up to what he is credited. Older
 * reports (and ones whose total was corrected by hand) can hold lines that add up to another sum.
 */
export function reconcileReportItems<T extends { amount: number }>(items: T[], total: number): T[] {
  const sum = items.reduce((value, item) => value + Math.round(item.amount * 100), 0);
  if (items.length === 0 || sum === 0 || sum === Math.round(total * 100)) return items;
  const amounts = distributeAmount(total, items.map((item) => item.amount));
  return items.map((item, index) => ({ ...item, amount: amounts[index] }));
}

/** Any date a report file holds (01.04.2025, 2025-04-01, Excel's 45748) as 2025-04-01; null when it isn't one. */
export function reportDateIso(value: string | null | undefined): string | null {
  const text = String(value ?? "").trim();
  const ru = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:\s.*)?$/u);
  if (ru) {
    const [day, month] = [Number(ru[1]), Number(ru[2])];
    if (month > 12 || month < 1 || day < 1 || day > 31) return null;
    return `${ru[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/u);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  if (/^\d{5}(?:\.\d+)?$/u.test(text)) {
    const serial = Math.floor(Number(text));
    // 1995 to 2064: an Excel day number, not a count of something.
    if (serial >= 34700 && serial <= 60000) return new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000).toISOString().slice(0, 10);
  }
  return null;
}

/** 01.04.2025 whatever way the date was stored; unknown text is returned as it is. */
export function reportDateLabel(value: string | null | undefined): string {
  const iso = reportDateIso(value);
  return iso ? iso.split("-").reverse().join(".") : String(value ?? "").trim();
}

const USAGE_TYPES: Record<string, string> = {
  subscription: "Подписка",
  "ad-supported": "С рекламой",
  advertising: "С рекламой",
  "free trial": "Пробная подписка",
  download: "Скачивание",
  streaming: "Стриминг",
  stream: "Стриминг",
  video: "Видео"
};

/** Distributors mix languages in one file: the artist reads all of it in Russian. */
export function usageTypeLabel(value: string | null | undefined): string | null {
  const text = String(value ?? "").trim();
  return text ? USAGE_TYPES[text.toLowerCase()] ?? text : null;
}

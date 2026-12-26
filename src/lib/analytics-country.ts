import { COUNTRIES } from "@/lib/countries";

/** Reports name countries differently: "RU" in one export, "Россия" in another, stored in upper case. */
const OTHER_NAMES: Record<string, string[]> = {
  AE: ["ОБЪЕДИНЕННЫЕ АРАБСКИЕ ЭМИРАТЫ", "ОБЪЕДИНЁННЫЕ АРАБСКИЕ ЭМИРАТЫ"],
  BY: ["БЕЛОРУССИЯ", "РЕСПУБЛИКА БЕЛАРУСЬ"],
  CZ: ["ЧЕШСКАЯ РЕСПУБЛИКА"],
  GB: ["СОЕДИНЕННОЕ КОРОЛЕВСТВО", "СОЕДИНЁННОЕ КОРОЛЕВСТВО"],
  KG: ["КЫРГЫЗСТАН"],
  KR: ["РЕСПУБЛИКА КОРЕЯ", "КОРЕЯ"],
  MD: ["РЕСПУБЛИКА МОЛДОВА", "МОЛДАВИЯ"],
  RU: ["РОССИЙСКАЯ ФЕДЕРАЦИЯ"],
  TM: ["ТУРКМЕНИЯ", "ТУРКМЕНИСТАН"],
  US: ["СОЕДИНЕННЫЕ ШТАТЫ", "СОЕДИНЁННЫЕ ШТАТЫ", "СОЕДИНЕННЫЕ ШТАТЫ АМЕРИКИ"]
};

const NAMES_BY_CODE = new Map<string, string[]>();
const CODE_BY_NAME = new Map<string, string>();

const regionNames = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["ru"], { type: "region" }) : null;
for (const { code, name } of COUNTRIES) {
  const names = new Set([name.toUpperCase(), ...(OTHER_NAMES[code] ?? [])]);
  const official = regionNames?.of(code)?.toUpperCase();
  if (official && official !== code) names.add(official);
  NAMES_BY_CODE.set(code, [...names]);
  for (const item of names) if (!CODE_BY_NAME.has(item)) CODE_BY_NAME.set(item, code);
}

/** One key per country, whichever way the report wrote it; an unknown name stays as it is. */
export function analyticsCountryKey(value: string): string {
  const upper = value.trim().toUpperCase();
  return CODE_BY_NAME.get(upper) ?? upper;
}

/** Every spelling the stored rows may have for the chosen country; null when nothing is chosen. */
export function analyticsCountryVariants(value: string | null | undefined): string[] | null {
  const upper = value?.trim().toUpperCase();
  if (!upper) return null;
  const key = analyticsCountryKey(upper);
  return Array.from(new Set([key, upper, ...(NAMES_BY_CODE.get(key) ?? [])]));
}

/** Adds up the rows of one country that came under different names. */
export function mergeAnalyticsCountries<T extends { country: string; streams: number; pay_streams: number }>(rows: T[]): T[] {
  const merged = new Map<string, T>();
  for (const row of rows) {
    const country = analyticsCountryKey(row.country);
    const known = merged.get(country);
    if (known) {
      known.streams += row.streams;
      known.pay_streams += row.pay_streams;
    } else merged.set(country, { ...row, country });
  }
  return [...merged.values()].sort((a, b) => b.streams - a.streams);
}

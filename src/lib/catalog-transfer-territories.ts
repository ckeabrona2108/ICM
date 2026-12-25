/**
 * «Территории» of the transfer sheet. One cell of text, always in one of three forms:
 * «Все страны», «Только: Россия, Казахстан», «Все страны, кроме: США».
 */
import { CIS_CODES, COUNTRIES } from "@/lib/countries";

export type TerritoryMode = "all" | "only" | "except";

const ALL = "Все страны";
const PREFIX = { only: "Только:", except: "Все страны, кроме:" } as const;
/** Other ways people write the same. */
const ALIASES: Record<string, string> = { рф: "RU", "российская федерация": "RU", белоруссия: "BY", киргизия: "KG", молдавия: "MD", "соединенные штаты": "US", англия: "GB", эмираты: "AE" };

const key = (name: string) => name.trim().toLowerCase().replace(/ё/gu, "е").replace(/[.\s]+/gu, " ").trim();
const BY_NAME = new Map(COUNTRIES.map((item) => [key(item.name), item.name]));
const BY_CODE = new Map(COUNTRIES.map((item) => [item.code, item.name]));

export const CIS_COUNTRIES = CIS_CODES.flatMap((code) => BY_CODE.get(code) ?? []);

/** Our spelling of a country's name or code, or null. */
function countryName(value: string): string | null {
  return BY_NAME.get(key(value)) ?? BY_CODE.get(ALIASES[key(value)] ?? value.trim().toUpperCase()) ?? null;
}

export function territoriesText(mode: TerritoryMode, countries: string[]): string {
  return mode === "all" ? ALL : `${PREFIX[mode]} ${countries.join(", ")}`.trim();
}

/** What the cell says; `unknown` — names that aren't countries. */
export function parseTerritories(value: string): { mode: TerritoryMode; countries: string[]; unknown: string[] } {
  const raw = value.trim();
  if (!raw || /^(все|все страны|весь мир|все территории|worldwide|world)$/iu.test(raw)) return { mode: "all", countries: [], unknown: [] };
  const except = /^(?:все(?: страны)?|весь мир)?[\s,]*кроме\s*:?/iu.exec(raw);
  const list = except ? raw.slice(except[0].length) : raw.replace(/^только\s*:?/iu, "");
  const countries = new Set<string>();
  const unknown: string[] = [];
  for (const part of list.split(/[,;\n]/u).filter((item) => item.trim())) {
    if (key(part) === "снг") CIS_COUNTRIES.forEach((name) => countries.add(name));
    else {
      const name = countryName(part);
      if (name) countries.add(name);
      else unknown.push(part.trim());
    }
  }
  return { mode: except ? "except" : "only", countries: [...countries], unknown };
}

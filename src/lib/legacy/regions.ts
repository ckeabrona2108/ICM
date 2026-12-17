/**
 * Documented reference of countries → world regions used by the international achievements.
 * Regions follow the continents of the UN geoscheme; Russia and Turkey count as Europe, the Caucasus
 * and Central Asia as Asia. A country that cannot be resolved to an ISO code is ignored, never guessed.
 */
import { COUNTRIES } from "@/lib/countries";

export const REGIONS = ["EUROPE", "ASIA", "AFRICA", "NORTH_AMERICA", "SOUTH_AMERICA", "OCEANIA"] as const;
export type Region = (typeof REGIONS)[number];

export const REGION_LABELS: Record<Region, string> = {
  EUROPE: "Европа",
  ASIA: "Азия",
  AFRICA: "Африка",
  NORTH_AMERICA: "Северная Америка",
  SOUTH_AMERICA: "Южная Америка",
  OCEANIA: "Океания"
};

const REGION_CODES: Record<Region, string> = {
  EUROPE:
    "AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM TR UA VA XK",
  ASIA:
    "AE AF AM AZ BD BH BN BT CN GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TW UZ VN YE",
  AFRICA:
    "AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW",
  NORTH_AMERICA:
    "AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI",
  SOUTH_AMERICA: "AR BO BR CL CO EC FK GF GY PE PY SR UY VE",
  OCEANIA: "AS AU CK FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS"
};

const CODE_TO_REGION = new Map<string, Region>();
for (const region of REGIONS) for (const code of REGION_CODES[region].split(" ")) CODE_TO_REGION.set(code, region);

export function regionOf(code: string): Region | null {
  return CODE_TO_REGION.get(code.toUpperCase()) ?? null;
}

let nameIndex: Map<string, string> | null = null;
const ALIASES: Record<string, string> = {
  "russian federation": "RU",
  "россия": "RU",
  "usa": "US",
  "united states of america": "US",
  "uk": "GB",
  "great britain": "GB",
  "england": "GB",
  "south korea": "KR",
  "korea, republic of": "KR",
  "vietnam": "VN",
  "türkiye": "TR",
  "czech republic": "CZ",
  "moldova, republic of": "MD",
  "iran, islamic republic of": "IR",
  "taiwan, province of china": "TW"
};

function buildIndex(): Map<string, string> {
  const index = new Map<string, string>();
  const english = typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
  for (const country of COUNTRIES) {
    index.set(country.code.toLowerCase(), country.code);
    index.set(country.name.toLowerCase(), country.code);
    const name = english?.of(country.code);
    if (name) index.set(name.toLowerCase(), country.code);
  }
  for (const code of CODE_TO_REGION.keys()) index.set(code.toLowerCase(), code);
  for (const [alias, code] of Object.entries(ALIASES)) index.set(alias, code);
  return index;
}

/** ISO 3166-1 alpha-2 code for a country value from a report, or null when it is not a known country. */
export function normalizeCountry(value: string | null | undefined): string | null {
  const key = value?.trim().toLowerCase();
  if (!key || key === "unknown" || key === "other" || key === "zz" || key === "—") return null;
  nameIndex ??= buildIndex();
  return nameIndex.get(key) ?? null;
}

import { z } from "zod";

/** Price categories of iTunes, in roubles: the same names and prices as in our distributor's form (2026-12-25). */
export interface ItunesPrice {
  id: string;
  name: string;
  rub: number;
  /** Only a single may have it. */
  singleOnly?: boolean;
}

export const ITUNES_RELEASE_PRICES: ItunesPrice[] = [
  { id: "14", name: "Digital 45", rub: 29, singleOnly: true },
  { id: "30", name: "Mini EP", rub: 39 },
  { id: "5", name: "EP", rub: 49 },
  { id: "31", name: "Mini Album One", rub: 59 },
  { id: "42", name: "Mini Album Two", rub: 59 },
  { id: "1", name: "Budget One", rub: 69 },
  { id: "32", name: "Budget Two", rub: 76 },
  { id: "2", name: "Back", rub: 79 },
  { id: "33", name: "Mid", rub: 89 },
  { id: "3", name: "Mid/Front", rub: 99 },
  { id: "34", name: "Front One", rub: 109 },
  { id: "40", name: "Front Two", rub: 119 },
  { id: "4", name: "Front/Plus", rub: 129 },
  { id: "50", name: "Deluxe One", rub: 139 },
  { id: "51", name: "Deluxe Two", rub: 149 },
  { id: "52", name: "Deluxe Three", rub: 179 },
  { id: "53", name: "Deluxe Four", rub: 199 }
];

export const ITUNES_TRACK_PRICES: ItunesPrice[] = [
  { id: "98", name: "Back", rub: 12 },
  { id: "99", name: "Mid", rub: 18 },
  { id: "100", name: "Front", rub: 22 }
];

/** For the CIS countries where iTunes counts in dollars. */
export const ITUNES_LOW_PRICES = [
  { id: "96", name: "Lowest", price: "0,29 $" },
  { id: "97", name: "Low", price: "0,49 $" }
];
export const ITUNES_LOW_PRICE_COUNTRIES =
  "Азербайджан, Армения, Беларусь, Грузия, Казахстан, Кыргызстан, Молдавия, Таджикистан, Туркмения, Узбекистан, Украина";

const line = z.string().trim().max(200);

export const itunesSettingsSchema = z.object({
  available: z.boolean(),
  /** No track fragments while the release is on preorder. */
  blockPreview: z.boolean(),
  /** Empty: the common start date. */
  startDate: line,
  releasePrice: line,
  trackPrice: line,
  lowPrice: line,
  /** Apple Digital Masters: the certified studio. */
  adm: z.object({ studio: line, email: line, country: line, city: line }).nullable()
});

export type ItunesSettings = z.infer<typeof itunesSettingsSchema>;

/** What the distributor's own form starts with. */
export const DEFAULT_ITUNES_SETTINGS: ItunesSettings = {
  available: true,
  blockPreview: true,
  startDate: "",
  releasePrice: "",
  trackPrice: "",
  lowPrice: "",
  adm: null
};

/** A new release isn't sold in iTunes until the artist chooses to; the distributor's form has it on. */
export const ITUNES_NOT_SOLD: ItunesSettings = { ...DEFAULT_ITUNES_SETTINGS, available: false };

export const NO_TRACK_PRICE = "iTunes: выберите цену трека.";

export function readItunesSettings(value: unknown): ItunesSettings | null {
  const parsed = itunesSettingsSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export const findReleasePrice = (id: string) => ITUNES_RELEASE_PRICES.find((item) => item.id === id) ?? null;
export const findTrackPrice = (id: string) => ITUNES_TRACK_PRICES.find((item) => item.id === id) ?? null;
export const findLowPrice = (id: string) => ITUNES_LOW_PRICES.find((item) => item.id === id) ?? null;

/** iTunes: a release costs no more than its tracks bought one by one. Null while the track price isn't set. */
export function maxReleasePrice(trackPriceId: string, trackCount: number): number | null {
  const track = findTrackPrice(trackPriceId);
  return track && trackCount > 0 ? track.rub * trackCount : null;
}

/** The release prices to choose from; one track is sold at the track price alone. */
export function releasePriceChoices(type: string | null, trackCount: number): ItunesPrice[] {
  if (trackCount === 1) return [];
  return ITUNES_RELEASE_PRICES.filter((item) => !item.singleOnly || type === "single");
}

/** Messages for the artist; empty when all is well. */
export function checkItunesSettings(settings: ItunesSettings, release: { type: string | null; trackCount: number }): string[] {
  if (!settings.available) return [];
  const problems: string[] = [];
  if (settings.startDate && Number.isNaN(Date.parse(settings.startDate))) problems.push("iTunes: укажите корректную дату старта.");
  if (!settings.trackPrice) problems.push(NO_TRACK_PRICE);
  else if (!findTrackPrice(settings.trackPrice)) problems.push("iTunes: выберите цену трека из списка.");
  if (settings.lowPrice && !findLowPrice(settings.lowPrice)) problems.push("iTunes: выберите сниженную цену из списка.");
  // One track has no price for the release: whatever was picked before is not sent.
  if (settings.releasePrice && release.trackCount !== 1) {
    const price = releasePriceChoices(release.type, release.trackCount).find((item) => item.id === settings.releasePrice);
    const max = maxReleasePrice(settings.trackPrice, release.trackCount);
    if (!price) problems.push("iTunes: эта цена релиза не подходит к типу релиза, выберите другую.");
    else if (max !== null && price.rub > max) {
      problems.push(`iTunes: релиз стоит ${price.rub} ₽, а все треки по отдельности — ${max} ₽. Выберите цену релиза не выше ${max} ₽.`);
    }
  }
  if (settings.adm) {
    const { studio, email, country, city } = settings.adm;
    if (!studio || !country || !city) problems.push("Apple Digital Masters: укажите название студии, страну и город.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) problems.push("Apple Digital Masters: укажите почту студии.");
  }
  return problems;
}

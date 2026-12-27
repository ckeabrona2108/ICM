/**
 * Where a release goes, as the artist set it: stores, countries, iTunes, AI cover. One reader for the artist's
 * cabinet, the review step and moderation, so «кроме» never turns into «только» on the way.
 */
import { formerGenre, needsSubgenre } from "@/lib/genres";
import { CIS_CODES, countryLabel } from "@/lib/countries";
import {
  findLowPrice,
  findReleasePrice,
  findTrackPrice,
  ITUNES_LOW_PRICE_COUNTRIES,
  readItunesSettings,
  type ItunesSettings
} from "@/lib/release-itunes";
import { allReleasePlatformCodes, getReleasePlatformLabel } from "@/lib/release-platforms";

export type TerritoryModeValue = "all" | "selected" | "exclude" | "cis";

/** What the artist said about each performer: found on the stores, a new one, or nothing at all. */
export interface ArtistCard {
  name: string;
  state: "new" | "found" | "unknown";
  links: Array<{ label: string; url: string }>;
}

export interface ReleaseDelivery {
  artistCards: ArtistCard[];
  genre: string;
  subgenre: string;
  platforms: {
    all: boolean;
    total: number;
    count: number;
    names: string[];
    /** Stores the release must not go to. */
    excluded: string[];
    label: string;
  };
  territories: {
    mode: TerritoryModeValue;
    all: boolean;
    countries: string[];
    /** «Все страны», «СНГ», «Только: …», «Все, кроме: …». */
    label: string;
    /** The same without a long list. */
    short: string;
  };
  coverAi: boolean;
  /** Null: sent before the artist was asked about iTunes, so it is sold as usual. */
  itunes: ItunesSettings | null;
  /** False when Apple Music is taken off: then the release isn't in iTunes either. */
  appleSelected: boolean;
}

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];

export function plural(count: number, one: string, few: string, many: string): string {
  const tens = count % 100;
  const units = count % 10;
  if (units === 1 && tens !== 11) return one;
  return units > 1 && units < 5 && (tens < 10 || tens > 20) ? few : many;
}

export function shortList(names: string[], limit = 4): string {
  return names.length > limit + 1 ? `${names.slice(0, limit).join(", ")} и ещё ${names.length - limit}` : names.join(", ");
}

const PERFORMER_ROLES = new Set(["исполнитель", "feat.", "remixer", "соисполнитель"]);
const PROFILE_LABELS: Record<string, string> = {
  yandex: "Яндекс Музыка", yandex_music: "Яндекс Музыка", vk_music: "VK Музыка", spotify: "Spotify",
  apple: "Apple Music", apple_music: "Apple Music", deezer: "Deezer", youtube: "YouTube Music", youtube_music: "YouTube Music"
};

function readArtistCards(persons: unknown): ArtistCard[] {
  const cards = new Map<string, ArtistCard>();
  for (const item of Array.isArray(persons) ? persons : []) {
    const person = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const name = typeof person.name === "string" ? person.name.trim() : "";
    if (!name || typeof person.role !== "string" || !PERFORMER_ROLES.has(person.role.trim().toLowerCase())) continue;
    const links = (Array.isArray(person.platformProfiles) ? person.platformProfiles : []).flatMap((profile: Record<string, unknown> | null) =>
      typeof profile?.url === "string" && profile.url.startsWith("https://")
        ? [{ label: PROFILE_LABELS[String(profile.platform)] ?? String(profile.platform), url: profile.url }]
        : []
    );
    const key = name.toLowerCase();
    const state = links.length > 0 ? "found" : person.isNewArtist === true ? "new" : "unknown";
    // One person in several roles is one card; the row that says something wins.
    if (!cards.has(key) || cards.get(key)!.state === "unknown") cards.set(key, { name, state, links });
  }
  return [...cards.values()];
}

/** Performers of the release, then guests of single tracks the artist said something about. */
function readAllArtistCards(data: Record<string, unknown>): ArtistCard[] {
  const release = readArtistCards(data.persons);
  const tracks = Array.isArray(data.tracks) ? data.tracks : [];
  const inTracks = readArtistCards(tracks.flatMap((track: { trackPersons?: unknown } | null) => (Array.isArray(track?.trackPersons) ? track.trackPersons : [])))
    .filter((card) => card.state !== "unknown");
  const same = (left: ArtistCard, right: ArtistCard) => left.name.toLowerCase() === right.name.toLowerCase();
  return [
    ...release.map((card) => (card.state === "unknown" ? inTracks.find((item) => same(item, card)) ?? card : card)),
    ...inTracks.filter((card) => !release.some((item) => same(item, card)))
  ];
}

/** An admin's edit of the people keeps what the artist said about those who stayed. */
export function keepArtistChoice<T extends { name: string }>(next: T[], previous: unknown): T[] {
  const known = new Map<string, Record<string, unknown>>();
  for (const item of Array.isArray(previous) ? previous : []) {
    if (item && typeof item.name === "string" && (item.isNewArtist || item.platformProfiles?.length)) known.set(item.name.trim().toLowerCase(), item);
  }
  return next.map((person) => {
    const before = known.get(person.name.trim().toLowerCase());
    if (!before) return person;
    return {
      ...person,
      ...(before.platformProfiles ? { platformProfiles: before.platformProfiles } : {}),
      ...(before.isNewArtist ? { isNewArtist: true } : {})
    };
  });
}

export function readReleaseDelivery(value: unknown): ReleaseDelivery {
  const data = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const total = allReleasePlatformCodes.length;
  const chosen = strings(data.platforms);
  // «Only some» saved with nothing chosen can only be an unfinished draft; old releases have no mode at all.
  const some = data.platformMode === "selected" || (data.platformMode === undefined && chosen.length > 0);
  const codes = some ? allReleasePlatformCodes.filter((code) => chosen.includes(code)) : allReleasePlatformCodes;
  const excluded = allReleasePlatformCodes.filter((code) => !codes.includes(code)).map(getReleasePlatformLabel);
  const all = excluded.length === 0;

  const mode = (["selected", "exclude", "cis"] as const).find((item) => item === data.territoryMode) ?? "all";
  const countries = (mode === "all" ? [] : mode === "cis" ? CIS_CODES : strings(data.territoryCountries)).map(countryLabel);
  const territory = (names: string) =>
    mode === "all"
      ? "Все страны"
      : mode === "cis"
        ? "Только СНГ"
        : countries.length === 0
          ? "Страны не выбраны"
          : `${mode === "exclude" ? "Все, кроме" : "Только"}: ${names}`;

  return {
    artistCards: readAllArtistCards(data),
    genre: typeof data.genre === "string" ? data.genre.trim() : "",
    subgenre: typeof data.subgenre === "string" ? data.subgenre.trim() : "",
    platforms: {
      all,
      total,
      count: codes.length,
      names: codes.map(getReleasePlatformLabel),
      excluded,
      label: all ? `Все ${total}` : codes.length === 0 ? "Площадки не выбраны" : `${codes.length} из ${total}`
    },
    territories: { mode, all: mode === "all", countries, label: territory(countries.join(", ")), short: territory(shortList(countries)) },
    coverAi: data.coverAi === true,
    itunes: readItunesSettings(data.itunes),
    appleSelected: codes.includes("apple_music")
  };
}

export type DeliveryRow = { label: string; value: string; /** The moderator has to change something in the form. */ attention?: boolean; links?: ArtistCard["links"] };

const date = (value: string) => (/^\d{4}-\d{2}-\d{2}/u.test(value) ? value.slice(0, 10).split("-").reverse().join(".") : value);

/** For moderation: the distributor's fields, in the order and wording of its form. */
export function deliveryRows(delivery: ReleaseDelivery, trackCount: number): DeliveryRow[] {
  const { platforms, territories, itunes } = delivery;
  const former = formerGenre(delivery.genre);
  const subgenre = delivery.subgenre || former?.subgenre || "";
  const rows: DeliveryRow[] = [
    ...delivery.artistCards.map((card) => ({
      label: `Карточка артиста: ${card.name}`,
      value:
        card.state === "new"
          ? "Новый артист, создать новую карточку"
          : card.state === "found"
            ? "Уже есть, привязать к ней"
            : "Артист не отметил, проверьте вручную",
      attention: card.state !== "found",
      ...(card.links.length ? { links: card.links } : {})
    })),
    ...(delivery.genre
      ? [
          { label: "Жанр", value: former ? `${former.genre} (у артиста: ${delivery.genre})` : delivery.genre },
          { label: "Поджанр", value: subgenre || (needsSubgenre(delivery.genre, "") || former ? "Артист не указал" : "Нет"), attention: !subgenre && Boolean(former || needsSubgenre(delivery.genre, "")) }
        ]
      : []),
    { label: "Использование ИИ (обложка)", value: delivery.coverAi ? "Да, поставить галочку" : "Нет", attention: delivery.coverAi },
    platforms.all
      ? { label: "Площадки", value: "На всех площадках" }
      : {
          label: "Площадки",
          value: platforms.count === 0 ? "Артист не выбрал ни одной" : `Только на некоторых: ${platforms.count} из ${platforms.total}`,
          attention: true
        }
  ];
  if (!platforms.all && platforms.count > 0) {
    // Whichever list is shorter is the one worth ticking by hand.
    if (platforms.excluded.length <= platforms.count) rows.push({ label: "Снять площадки", value: platforms.excluded.join(", "), attention: true });
    else rows.push({ label: "Оставить только", value: platforms.names.join(", "), attention: true });
  }
  rows.push({
    label: "Территории",
    value:
      territories.mode === "all"
        ? "Во всех странах"
        : territories.mode === "cis"
          ? "В СНГ"
          : `${territories.mode === "exclude" ? "Во всех, кроме" : "Только в определённых странах"}: ${territories.countries.join(", ") || "страны не выбраны"}`,
    attention: !territories.all
  });

  if (!delivery.appleSelected) return [...rows, { label: "Доступен в iTunes", value: "Нет: Apple Music снят артистом", attention: true }];
  if (!itunes) return [...rows, { label: "iTunes", value: "Как обычно, артиста об этом не спрашивали" }];
  if (!itunes.available) return [...rows, { label: "Доступен в iTunes", value: "Нет, снять галочку", attention: true }];

  const releasePrice = trackCount === 1 ? null : findReleasePrice(itunes.releasePrice);
  const trackPrice = findTrackPrice(itunes.trackPrice);
  const lowPrice = findLowPrice(itunes.lowPrice);
  rows.push(
    { label: "Доступен в iTunes", value: "Да" },
    { label: "Запрет предпрослушивания", value: itunes.blockPreview ? "Да" : "Нет, снять галочку", attention: !itunes.blockPreview },
    { label: "Дата старта iTunes", value: itunes.startDate ? date(itunes.startDate) : "Как общая дата старта", attention: Boolean(itunes.startDate) },
    { label: "Ценовая категория релиза", value: releasePrice ? `${releasePrice.name}, ${releasePrice.rub} ₽` : "Не указана", attention: Boolean(releasePrice) },
    { label: "Ценовая категория трека", value: trackPrice ? `${trackPrice.name}, ${trackPrice.rub} ₽` : "Не указана", attention: Boolean(trackPrice) },
    {
      label: "Минимальная ценовая категория трека",
      value: lowPrice ? `${lowPrice.name}, ${lowPrice.price}. Страны: ${ITUNES_LOW_PRICE_COUNTRIES}` : "Нет",
      attention: Boolean(lowPrice)
    },
    {
      label: "Apple Digital Masters (ADM)",
      value: itunes.adm ? `Да. Студия: ${itunes.adm.studio}, ${itunes.adm.email}, ${itunes.adm.country}, ${itunes.adm.city}` : "Нет",
      attention: Boolean(itunes.adm)
    }
  );
  return rows;
}

/** iTunes in one line, for the review step and the list of changes. */
export function itunesSummary(delivery: ReleaseDelivery, trackCount: number): string {
  const { itunes } = delivery;
  if (!delivery.appleSelected) return "Нет: Apple Music снят";
  if (!itunes) return "Как обычно";
  if (!itunes.available) return "Недоступен";
  const releasePrice = trackCount === 1 ? null : findReleasePrice(itunes.releasePrice);
  const trackPrice = findTrackPrice(itunes.trackPrice);
  const lowPrice = findLowPrice(itunes.lowPrice);
  return [
    "Доступен",
    itunes.startDate ? `с ${date(itunes.startDate)}` : "",
    trackPrice ? `трек ${trackPrice.rub} ₽` : "",
    releasePrice ? `релиз ${releasePrice.rub} ₽ (${releasePrice.name})` : "",
    lowPrice ? `в СНГ ${lowPrice.price}` : "",
    itunes.blockPreview ? "" : "отрывки до выхода открыты",
    itunes.adm ? `ADM: ${itunes.adm.studio}` : ""
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * Catalog transfer requests, shared by the cabinet, the admin queue and the server.
 *
 * An artist moves releases that are already on the platforms (Believe, Zvonko itself, any other
 * aggregator) to us. Nothing is uploaded again: the artist fills one row per track with the same
 * 28 columns the transfer sheet has («Перенос 2.xlsx»: I. Релиз, II. Трек-лист), the admin downloads that sheet and sends it to Zvonko, and
 * when Zvonko is done the releases come into the cabinet through the Zvonko catalog binding,
 * with the same UPC, ISRC and play history.
 *
 * The artist never sees Zvonko's name: his statuses speak of «перенос».
 */

import { parseTerritories, territoriesText } from "@/lib/catalog-transfer-territories";

export const TRANSFER_MAX_RELEASES = 200;
export const TRANSFER_MAX_TRACKS_PER_RELEASE = 60;
export const TRANSFER_IMPRINT = "ICECREAMMUSIC";
export const TRANSFER_TERRITORIES = "Все страны";
export const TRANSFER_NO_CLIP = "00:00:00 / 00:00:00";
/** Artist columns in the sheet's «ВК / Apple Music / Spotify» block. */
export const TRANSFER_MAX_ARTIST_LINKS = 7;

/** The «Список» sheet: what the drop-downs allow. */
export const TRANSFER_RELEASE_TYPES = ["Single", "Maxi-Single", "EP", "Album", "Mixtype"] as const;
export const TRANSFER_LANGUAGES = [
  "Русский (Russian)", "Английский (English)", "Украинский (Ukrainian)", "Казахский (Kazakh)", "Румынский (Romanian)", "Белорусский (Belarusian)",
  "Эстонский (Estonian)", "Латышский (Latvian)", "Литовский (Lithuanian)", "Азербайджанский (Azeri)", "Армянский (Armenian)", "Грузинский (Georgian)", "Киргизский (Kyrgyz)", "Таджикский (Tajik)",
  "Туркменский (Turkmen)", "Узбекский (Uzbek)", "Польский (Polish)", "Арабский (Arabic)", "Турецкий (Turkish)", "Вьетнамский (Vietnamese)",
  "Французский (French)", "Немецкий (German)", "Испанский (Spanish)", "Итальянский (Italian)", "Финский (Finnish)", "Норвежский (Norwegian)",
  "Каталанский (Catalan)", "Португальский (Portuguese)", "Африкаанс (Afrikaans)", "Бенгальский (Bengali)", "Болгарский (Bulgarian)", "Чешский (Czech)",
  "Датский (Danish)", "Нидерландский (Голландский) (Dutch)", "Греческий (новогреческий) (Greek)", "Иврит (Hebrew)", "Хинди (Hindi)", "Венгерский (Hungarian)",
  "Исландский (Icelandic)", "Индонезийский (Indonesian)", "Ирландский (Irish)", "Японский (Japanese)", "Корейский (Korean)", "Лаосский (Lao)",
  "Латинский (Latin)", "Малайский (Malay)", "Персидский (Persian)", "Пенджабский (Punjabi)", "Санскрит (Sanskrit)", "Словацкий (Slovak)",
  "Словенский (Slovenian)", "Шведский (Swedish)", "Тагальский (Tagalog)", "Тамильский (Tamil)", "Телугу (Telugu)", "Тайский (Thai)",
  "Урду (Urdu)", "Зулу (Zulu)", "Татарский (Tatar)", "Китайский (Chinese)", "Хорватский (Croatian)", "Гаитянский (Haitian)",
  "Авестийский (Avestan)", "Чеченский (CE)", "Чувашский (CV)"
] as const;
export type CatalogTransferStatus = "review" | "changes" | "sent" | "transferring" | "done" | "rejected" | "withdrawn";

export const TRANSFER_STATUS_LABEL: Record<CatalogTransferStatus, string> = {
  review: "На проверке",
  changes: "Нужны правки",
  sent: "Отправлено на перенос",
  transferring: "Переносится",
  done: "Готово",
  rejected: "Отклонено",
  withdrawn: "Отозвана"
};

/** What the artist reads under the status. */
export const TRANSFER_STATUS_HINT: Record<CatalogTransferStatus, string> = {
  review: "Проверяем данные. Если что-то не так, вернём заявку с комментарием.",
  changes: "Исправьте то, что указано в комментарии, и отправьте заявку снова.",
  sent: "Заявка передана на перенос. Не снимайте релизы у прежнего дистрибьютора, пока перенос не закончен.",
  transferring: "Релизы переносятся, обычно это занимает от 1 до 3 месяцев. Не снимайте релизы у прежнего дистрибьютора, пока перенос не закончен.",
  done: "Релизы перенесены: они в разделе «Все релизы» и на площадках. Теперь их можно снять у прежнего дистрибьютора.",
  rejected: "Заявку отклонили, причина указана ниже.",
  withdrawn: "Вы отозвали заявку."
};

/** The hint for this very request: what has arrived and what stays where it was. */
export function transferHint(request: Pick<CatalogTransferRequest, "status" | "releases">): string {
  const moving = request.status === "sent" || request.status === "transferring";
  const hint = moving && isTransferArrived(request)
    ? "Релизы уже в вашем кабинете. Проверяем, что они вышли на площадках. Пока не снимайте их у прежнего дистрибьютора."
    : TRANSFER_STATUS_HINT[request.status];
  const staying = request.status === "done" ? request.releases.filter((release) => release.skipped).map((release) => `«${release.title}»`) : [];
  if (staying.length === 0) return hint;
  const names = staying.length > 5 ? `${staying.slice(0, 5).join(", ")} и ещё ${staying.length - 5}` : staying.join(", ");
  return `${hint} Кроме ${names}: их перенести не получилось, не снимайте их.`;
}

/** The releases the contract covers: one taken out before it was signed is not in it, one taken out later stays. */
export function transferContractReleases(request: Pick<CatalogTransferRequest, "releases" | "contract">): CatalogTransferRelease[] {
  return request.releases.filter((release) => !release.skipped || (request.contract !== undefined && release.skipped.at > request.contract.signedAt));
}

/** The path every request goes, as the artist sees it. */
export const TRANSFER_STEPS: Array<{ status: CatalogTransferStatus; label: string }> = [
  { status: "review", label: "Проверка" },
  { status: "sent", label: "Отправлено" },
  { status: "transferring", label: "Перенос" },
  { status: "done", label: "Готово" }
];

/** Index of the current step; null when the request is off the path (rejected, withdrawn). */
export function transferStep(status: CatalogTransferStatus): number | null {
  const index = TRANSFER_STEPS.findIndex((step) => step.status === (status === "changes" ? "review" : status));
  return index === -1 ? null : index;
}

/** Requests the artist can still edit or withdraw. */
export const TRANSFER_EDITABLE: CatalogTransferStatus[] = ["review", "changes"];
/** Requests that still wait for something from us or from the transfer. */
export const TRANSFER_OPEN: CatalogTransferStatus[] = ["review", "changes", "sent", "transferring"];

export const PREVIOUS_DISTRIBUTORS = ["Believe", "Zvonko Digital", "ONErpm", "FreshTunes", "Distrokid", "TuneCore", "Ditto", "CD Baby", "Sferoom"] as const;

export interface CatalogTransferTrack {
  isrc: string;
  /** Title with the subtitle in brackets. */
  title: string;
  /** «Исполнители» of the track: may have a guest the release line doesn't. */
  artist: string;
  /** «Изготовитель фонограммы». */
  producer: string;
  language: string;
  /** «TikTok / Рингтон»: start of the clip and of the ringtone. */
  clip: string;
  /** «Текст / Караоке». */
  hasLyrics: boolean;
  musicAuthors: string;
  lyricsAuthors: string;
  explicit: boolean;
  /** Our share of the copyright and of the related (neighbouring) rights, %. */
  copyrightShare: number;
  relatedShare: number;
  /** «Общий объем» of both rights, %; «Год выпуска»; «Начало действия прав», YYYY-MM-DD. Requests sent before these were asked don't have them. */
  copyrightTotal?: number;
  relatedTotal?: number;
  year?: number;
  rightsStart?: string;
}

export interface CatalogTransferRelease {
  upc: string;
  title: string;
  artist: string;
  type: string;
  genre: string;
  subgenre: string;
  imprint: string;
  territories: string;
  /** Original release date, YYYY-MM-DD. */
  releaseDate: string;
  tracks: CatalogTransferTrack[];
  /** Our release created when the admin bound it from Zvonko's catalog. */
  boundReleaseId?: string | null;
  /** «Не переносим»: this one stays with the previous distributor, the rest go on. */
  skipped?: { at: string; reason: string } | null;
}

/** Still expected: neither in the cabinet nor taken out of the transfer. */
export const isTransferPending = (release: Pick<CatalogTransferRelease, "boundReleaseId" | "skipped">) => !release.boundReleaseId && !release.skipped;

/** Nothing is awaited any more and something did arrive: only the admin's check of the stores is left. */
export const isTransferArrived = (request: { releases: Array<Pick<CatalogTransferRelease, "boundReleaseId" | "skipped">> }) =>
  request.releases.some((release) => release.boundReleaseId) && !request.releases.some(isTransferPending);

/** The artist's existing pages, so the releases stay on them. */
export interface TransferArtistLinks {
  artist: string;
  vk: string;
  apple: string;
  spotify: string;
}

export interface CatalogTransferEvent {
  status: CatalogTransferStatus;
  at: string;
  by: "artist" | "admin";
  note: string | null;
}

/** The licence contract the artist signed for the releases of this request. The document is built from it. */
export interface TransferContractSigned {
  /** «1538/2»: the main contract's number and the request's own. */
  number: string;
  /** Moscow day, YYYY-MM-DD. */
  date: string;
  signedAt: string;
  mainNumber: number;
  /** When the main contract was signed: finds the details and signature as they were then. */
  mainSignedAt: string;
  template: number;
  /** For reports, as it was on the signing day. */
  email: string;
  ip: string | null;
}

export interface CatalogTransferRequest {
  id: string;
  userId: string;
  previousDistributor: string;
  releases: CatalogTransferRelease[];
  artistLinks?: TransferArtistLinks[];
  /** Missing in requests sent before 2026-12-27, until the artist signs. */
  contract?: TransferContractSigned;
  status: CatalogTransferStatus;
  /** The last comment for the artist (changes asked, rejection reason). */
  comment: string | null;
  history: CatalogTransferEvent[];
  /** Codes the admin corrected and releases he took out, newest last. */
  edits?: Array<{ at: string; text: string }>;
  createdAt: string;
  updatedAt: string;
}

/** Taken on by us: from here the artist's copy of the contract carries our signature too. */
export const TRANSFER_CONTRACT_COUNTERSIGNED: readonly CatalogTransferStatus[] = ["sent", "transferring", "done"];

/** Number for the next contract: requests keep theirs for good, withdrawn ones too. */
export function nextTransferContractNumber(mainNumber: number, requests: Array<Pick<CatalogTransferRequest, "contract">>): string {
  const last = Math.max(0, ...requests.map((item) => Number(item.contract?.number.split("/")[1]) || 0));
  return `${mainNumber}/${last + 1}`;
}

export interface TransferDraftInput {
  previousDistributor?: unknown;
  releases?: unknown;
  artistLinks?: unknown;
  consent?: unknown;
}

export interface TransferValidation {
  value: { previousDistributor: string; releases: CatalogTransferRelease[]; artistLinks: TransferArtistLinks[] } | null;
  /** Field errors as «release index / track index / field» → message, plus "form" for the whole form. */
  errors: Record<string, string>;
}

const ISRC_RE = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/u;

function text(value: unknown, max = 300): string {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : typeof value === "number" ? String(value) : "";
}

export function cleanUpc(value: unknown): string {
  return text(value, 40).replace(/\D/gu, "");
}

export function cleanIsrc(value: unknown): string {
  return text(value, 40).toUpperCase().replace(/[^A-Z0-9]/gu, "");
}

function share(value: unknown): number {
  const n = typeof value === "number" ? value : Number(String(value ?? "").replace(",", ".").replace("%", "").trim());
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

/** «03.10.2025», «2025-10-03», «3.10.25», Excel's day number 45933 → «2025-10-03», or "". */
export function cleanReleaseDate(value: unknown): string {
  const raw = text(value, 40);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/u.exec(raw);
  const ru = /^(\d{1,2})[./](\d{1,2})[./](\d{2,4})$/u.exec(raw);
  let y: number, m: number, d: number;
  if (/^\d{5}(\.\d+)?$/u.test(raw)) {
    const day = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(raw)) * 86_400_000);
    [y, m, d] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()];
  } else if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (ru) [d, m, y] = [Number(ru[1]), Number(ru[2]), Number(ru[3].length === 2 ? `20${ru[3]}` : ru[3])];
  else return "";
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return "";
  if (y < 1950 || date.getTime() > Date.now() + 24 * 3600 * 1000) return "";
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function explicitFlag(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  const raw = text(value, 20).toLowerCase();
  return raw === "+" || raw === "да" || raw === "yes" || raw === "explicit" || raw === "true" || raw === "1";
}

const TYPE_ALIASES: Record<string, string> = { сингл: "Single", "макси-сингл": "Maxi-Single", "maxi single": "Maxi-Single", "мини-альбом": "EP", альбом: "Album", mixtape: "Mixtype", микстейп: "Mixtype" };

/** A type from the sheet's list, or "" when it isn't one. */
export function cleanReleaseType(value: unknown): string {
  const raw = text(value, 40).toLowerCase();
  return TRANSFER_RELEASE_TYPES.find((item) => item.toLowerCase() === raw) ?? TYPE_ALIASES[raw] ?? "";
}

/** «Русский», «Russian» or «Русский (Russian)» → the list's wording; "" when unknown. */
export function cleanLanguage(value: unknown): string {
  const raw = text(value, 80).toLowerCase();
  if (!raw) return "";
  return TRANSFER_LANGUAGES.find((item) => {
    const full = item.toLowerCase();
    return full === raw || full.startsWith(`${raw} (`) || full.endsWith(`(${raw})`);
  }) ?? "";
}

export function guessReleaseType(tracks: number): string {
  return tracks <= 1 ? "Single" : tracks <= 3 ? "Maxi-Single" : tracks <= 6 ? "EP" : "Album";
}

const CLIP_RE = /^\d{2}:\d{2}:\d{2} \/ \d{2}:\d{2}:\d{2}$/u;
const URL_RE = /^https?:\/\/[^\s"<>]+$/iu;

function cleanClip(value: unknown): string {
  return text(value, 40).replace(/\s*\/\s*/u, " / ") || TRANSFER_NO_CLIP;
}

/** Excel drops the leading zero of a UPC kept as a number: put back when the check digit agrees. */
function restoreUpcZero(upc: string): string {
  return /^\d{10,11}$/u.test(upc) && upcLooksValid(upc.padStart(12, "0")) ? upc.padStart(12, "0") : upc;
}

/** The ways one UPC may be written down: as given, without leading zeros, as UPC-A and as EAN-13. */
export function upcForms(upc: string): string[] {
  const bare = upc.replace(/^0+/u, "");
  return [...new Set([upc, bare, bare.padStart(12, "0"), bare.padStart(13, "0")])];
}

/** «1 релиз», «22 релиза», «11 релизов». */
export function releasesCount(n: number): string {
  const [one, two] = [n % 10, n % 100];
  if (one === 1 && two !== 11) return `${n} релиз`;
  return one >= 2 && one <= 4 && (two < 12 || two > 14) ? `${n} релиза` : `${n} релизов`;
}

/** Valid EAN-13 / UPC-A check digit (12 or 13 digits). */
export function upcLooksValid(upc: string): boolean {
  if (!/^\d{12,13}$/u.test(upc)) return false;
  const digits = upc.padStart(13, "0").split("").map(Number);
  const sum = digits.slice(0, 12).reduce((acc, digit, index) => acc + digit * (index % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === digits[12];
}

/** Checks and cleans what the artist sent. Errors use keys like "r0.upc", "r0.t2.isrc", "form". */
export function validateTransferDraft(input: TransferDraftInput, options: { requireConsent?: boolean } = {}): TransferValidation {
  const errors: Record<string, string> = {};
  const previousDistributor = text(input.previousDistributor, 80);
  if (previousDistributor.length < 2) errors.previousDistributor = "Укажите, где релизы выпускались раньше.";
  if (options.requireConsent && input.consent !== true) errors.consent = "Подтвердите, что права на релизы ваши.";

  const rawReleases = Array.isArray(input.releases) ? input.releases : [];
  if (rawReleases.length === 0) errors.form = "Добавьте хотя бы один релиз.";
  if (rawReleases.length > TRANSFER_MAX_RELEASES) errors.form = `В одной заявке — не больше ${TRANSFER_MAX_RELEASES} релизов. Остальные отправьте следующей заявкой.`;

  const seenUpc = new Map<string, number>();
  const releases: CatalogTransferRelease[] = rawReleases.slice(0, TRANSFER_MAX_RELEASES).map((raw, r) => {
    const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const upc = cleanUpc(item.upc);
    const territories = parseTerritories(text(item.territories, 8000));
    const release: CatalogTransferRelease = {
      upc,
      title: text(item.title, 200),
      artist: text(item.artist, 300),
      type: cleanReleaseType(item.type),
      genre: text(item.genre, 60),
      subgenre: text(item.subgenre, 60),
      imprint: text(item.imprint, 120),
      territories: territoriesText(territories.mode, territories.countries),
      releaseDate: cleanReleaseDate(item.releaseDate),
      tracks: []
    };
    if (!upc) errors[`r${r}.upc`] = "Укажите UPC.";
    else if (!upcLooksValid(upc)) errors[`r${r}.upc`] = "UPC выглядит неверно: проверьте цифры.";
    else if (seenUpc.has(upc)) errors[`r${r}.upc`] = `Этот UPC уже есть в релизе ${(seenUpc.get(upc) ?? 0) + 1}.`;
    else seenUpc.set(upc, r);
    if (!release.artist) errors[`r${r}.artist`] = "Укажите исполнителя.";
    if (!release.type) errors[`r${r}.type`] = "Выберите тип релиза.";
    if (!release.genre) errors[`r${r}.genre`] = "Укажите жанр.";
    if (!release.imprint) errors[`r${r}.imprint`] = "Укажите лейбл или отметьте, что своего нет.";
    if (territories.unknown.length > 0) errors[`r${r}.territories`] = `Не нашли страны: ${territories.unknown.slice(0, 3).join(", ")}. Выберите их из списка.`;
    else if (territories.mode !== "all" && territories.countries.length === 0) errors[`r${r}.territories`] = "Выберите хотя бы одну страну.";
    if (!release.releaseDate) errors[`r${r}.releaseDate`] = "Укажите дату первого выхода, например 03.10.2025.";

    // Within one release only: a single and the album it is on share the recording's ISRC.
    const seenIsrc = new Map<string, string>();
    const rawTracks = Array.isArray(item.tracks) ? item.tracks : [];
    if (rawTracks.length === 0) errors[`r${r}.tracks`] = "Добавьте треки релиза.";
    if (rawTracks.length > TRANSFER_MAX_TRACKS_PER_RELEASE) errors[`r${r}.tracks`] = `Не больше ${TRANSFER_MAX_TRACKS_PER_RELEASE} треков в релизе.`;
    release.tracks = rawTracks.slice(0, TRANSFER_MAX_TRACKS_PER_RELEASE).map((rawTrack, t) => {
      const tr = (rawTrack && typeof rawTrack === "object" ? rawTrack : {}) as Record<string, unknown>;
      const isrc = cleanIsrc(tr.isrc);
      const copyrightShare = tr.copyrightShare === undefined || tr.copyrightShare === "" ? 100 : share(tr.copyrightShare);
      const relatedShare = tr.relatedShare === undefined || tr.relatedShare === "" ? 100 : share(tr.relatedShare);
      const copyrightTotal = tr.copyrightTotal === undefined || tr.copyrightTotal === "" ? 100 : share(tr.copyrightTotal);
      const relatedTotal = tr.relatedTotal === undefined || tr.relatedTotal === "" ? 100 : share(tr.relatedTotal);
      // Left empty: the release's own date, as in the sheet.
      const yearText = text(tr.year, 10);
      const year = Number(yearText || release.releaseDate.slice(0, 4));
      const startText = text(tr.rightsStart, 40);
      const rightsStart = startText ? cleanReleaseDate(startText) : release.releaseDate;
      const track: CatalogTransferTrack = {
        isrc,
        title: text(tr.title, 200),
        artist: text(tr.artist, 300) || release.artist,
        producer: text(tr.producer, 300),
        language: cleanLanguage(tr.language),
        clip: cleanClip(tr.clip),
        hasLyrics: explicitFlag(tr.hasLyrics),
        musicAuthors: text(tr.musicAuthors, 300),
        lyricsAuthors: text(tr.lyricsAuthors, 300),
        explicit: explicitFlag(tr.explicit),
        copyrightShare,
        relatedShare,
        copyrightTotal,
        relatedTotal,
        year,
        rightsStart
      };
      const at = `r${r}.t${t}`;
      if (!isrc) errors[`${at}.isrc`] = "Укажите ISRC.";
      else if (!ISRC_RE.test(isrc)) errors[`${at}.isrc`] = "ISRC из 12 знаков, например RUA1H2565940.";
      else if (seenIsrc.has(isrc)) errors[`${at}.isrc`] = `Этот ISRC уже указан у трека «${seenIsrc.get(isrc)}».`;
      else seenIsrc.set(isrc, track.title || isrc);
      if (!track.title) errors[`${at}.title`] = "Укажите название трека.";
      if (!track.musicAuthors) errors[`${at}.musicAuthors`] = "Укажите автора музыки.";
      if (!track.lyricsAuthors) errors[`${at}.lyricsAuthors`] = "Укажите автора текста. Если текста нет, напишите «Без слов».";
      if (!track.producer) errors[`${at}.producer`] = "Укажите изготовителя фонограммы.";
      if (!track.language) errors[`${at}.language`] = "Выберите язык исполнения.";
      if (!CLIP_RE.test(track.clip)) errors[`${at}.clip`] = `Формат: ${TRANSFER_NO_CLIP}.`;
      if (!(copyrightShare > 0 && copyrightShare <= 100)) errors[`${at}.copyrightShare`] = "Доля от 1 до 100%.";
      if (!(relatedShare > 0 && relatedShare <= 100)) errors[`${at}.relatedShare`] = "Доля от 1 до 100%.";
      if (!(copyrightTotal > 0 && copyrightTotal <= 100)) errors[`${at}.copyrightTotal`] = "Объём от 1 до 100%.";
      else if (copyrightShare <= 100 && copyrightShare > copyrightTotal) errors[`${at}.copyrightTotal`] = "Общий объём не может быть меньше вашей доли.";
      if (!(relatedTotal > 0 && relatedTotal <= 100)) errors[`${at}.relatedTotal`] = "Объём от 1 до 100%.";
      else if (relatedShare <= 100 && relatedShare > relatedTotal) errors[`${at}.relatedTotal`] = "Общий объём не может быть меньше вашей доли.";
      if (yearText && !(Number.isInteger(year) && year >= 1950 && year <= new Date().getFullYear())) errors[`${at}.year`] = "Укажите год, например 2025.";
      if (startText && !rightsStart) errors[`${at}.rightsStart`] = "Укажите дату, например 03.10.2025.";
      return track;
    });
    // A single is called like its track.
    if (!release.title && release.tracks.length === 1) release.title = release.tracks[0].title;
    if (!release.title) errors[`r${r}.title`] = "Укажите название релиза.";
    return release;
  });

  const rawLinks = Array.isArray(input.artistLinks) ? input.artistLinks : [];
  const artistLinks = rawLinks
    .map((raw) => {
      const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      return { artist: text(item.artist, 200), vk: text(item.vk, 500), apple: text(item.apple, 500), spotify: text(item.spotify, 500) };
    })
    .filter((item) => item.vk || item.apple || item.spotify);
  if (artistLinks.length > TRANSFER_MAX_ARTIST_LINKS) errors.artistLinks = `Ссылки можно указать не больше чем для ${TRANSFER_MAX_ARTIST_LINKS} артистов.`;
  else if (artistLinks.some((item) => !item.artist)) errors.artistLinks = "Напишите, какому артисту принадлежат ссылки.";
  else if (artistLinks.some((item) => [item.vk, item.apple, item.spotify].some((link) => link && !URL_RE.test(link)))) errors.artistLinks = "Ссылка должна начинаться с https://";

  return { value: Object.keys(errors).length === 0 ? { previousDistributor, releases, artistLinks } : null, errors };
}

export function transferTrackCount(request: Pick<CatalogTransferRequest, "releases">): number {
  return request.releases.reduce((sum, release) => sum + release.tracks.length, 0);
}

/** «03.10.2025» from «2025-10-03». */
export function ruDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/u.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/* ---------- Paste from Excel / a transfer sheet ---------- */

export type TransferHintField =
  | "releaseTitle" | "artist" | "type" | "genre" | "subgenre" | "imprint" | "releaseDate" | "territories"
  | "clip" | "hasLyrics" | "language" | "isrc" | "upc" | "code" | "title" | "musicAuthors" | "lyricsAuthors"
  | "trackArtist" | "producer" | "copyrightShare" | "relatedShare" | "year" | "copyrightTotal" | "relatedTotal" | "explicit" | "rightsStart";

/** What to write in each column: shown on the site and in the Excel file (there up to 255 characters). */
export const TRANSFER_HINTS: Record<TransferHintField, { hint: string; example: string }> = {
  releaseTitle: { hint: "Название релиза, как на площадках. Подзаголовок пишите в скобках. У сингла совпадает с названием трека.", example: "Полночь (Deluxe)" },
  artist: { hint: "Все артисты релиза через запятую, как на обложке и площадках. Не ФИО, а имена артистов.", example: "Alex Wave, Луна" },
  type: { hint: "Single — один трек. Maxi-Single — 2–3 трека. EP — 4–6 треков. Album — от 7 треков. Mixtype — микстейп. Если на площадках указан другой тип, выберите его.", example: "Single" },
  genre: { hint: "Основной жанр, который стоит у релиза на площадках. Один.", example: "Hip Hop/Rap" },
  subgenre: { hint: "Более точный жанр. Если его не было, оставьте пустым.", example: "Alternative Rock" },
  imprint: { hint: "Лейбл, под которым вышел именно этот релиз: он указан на площадках рядом с годом. У разных релизов импринт может быть разным. Если своего лейбла нет, оставьте ICECREAMMUSIC.", example: "Moon Records" },
  releaseDate: { hint: "Когда релиз впервые вышел на площадках. Не дата переноса.", example: "03.10.2025" },
  territories: { hint: "Где релиз доступен: «Все страны», «Только: Россия, Казахстан» или «Все страны, кроме: США».", example: "Все страны" },
  clip: { hint: "С какого момента начинать отрывок для TikTok и рингтон: часы:минуты:секунды. Если не выбирали, оставьте нули.", example: "00:00:45 / 00:00:45" },
  hasLyrics: { hint: "«Да», если текст песни загружали прежнему дистрибьютору и он показывается на площадках. Если не загружали, «Нет».", example: "Да" },
  language: { hint: "На каком языке поют в треке. Выберите из списка.", example: "Русский (Russian)" },
  isrc: { hint: "Код трека, 12 знаков. У каждого трека свой. Есть в кабинете прежнего дистрибьютора. Возьмите старый код, иначе прослушивания не сохранятся.", example: "RUA1H2565940" },
  upc: { hint: "Код релиза, 12–13 цифр. Один на все треки релиза. Есть в кабинете прежнего дистрибьютора.", example: "5063827183566" },
  code: { hint: "Служебный код. Не заполняйте.", example: "" },
  title: { hint: "Название трека, как на площадках. Подзаголовок пишите в скобках.", example: "Рассвет (Remix)" },
  musicAuthors: { hint: "ФИО того, кто написал музыку или бит. Не псевдоним. Если авторов несколько, через запятую.", example: "Иванов Иван Иванович" },
  lyricsAuthors: { hint: "ФИО того, кто написал текст. Если авторов несколько, через запятую. Если слов в треке нет, напишите «Без слов».", example: "Петров Пётр Петрович" },
  trackArtist: { hint: "Артисты этого трека через запятую. Заполняйте, если они отличаются от артистов релиза, например есть гость.", example: "Alex Wave, Гость" },
  producer: { hint: "ФИО того, кому принадлежит запись трека. Обычно это сам артист. Если их несколько, через запятую.", example: "Петров Пётр Петрович" },
  copyrightShare: { hint: "Сколько процентов прав на музыку и текст вы передаёте. Если все права ваши, 100.", example: "100" },
  relatedShare: { hint: "Сколько процентов прав на саму запись вы передаёте. Если запись целиком ваша, 100.", example: "100" },
  year: { hint: "Год, когда трек впервые вышел. Если оставить пустым, возьмём из даты выпуска.", example: "2025" },
  copyrightTotal: { hint: "Сколько процентов прав на музыку и текст собрано у всех владельцев вместе. Обычно 100. Если оставить пустым, поставим 100.", example: "100" },
  relatedTotal: { hint: "Сколько процентов прав на запись собрано у всех владельцев вместе. Обычно 100. Если оставить пустым, поставим 100.", example: "100" },
  rightsStart: { hint: "С какого дня у вас права на трек. Обычно это дата выпуска. Если оставить пустым, поставим её.", example: "03.10.2025" },
  explicit: { hint: "«Да», если в треке есть мат. Поставьте так же, как сейчас на площадках.", example: "Нет" }
};

/** The transfer sheet's 28 columns; null — the row numbers, which we set ourselves. */
export const SHEET_ORDER: Array<TransferHintField | null> = [
  null, "releaseTitle", "artist", "type", "genre", "subgenre", "imprint", "releaseDate", "territories",
  null, "clip", "hasLyrics", "language", "isrc", "upc", "code", "title", "musicAuthors", "lyricsAuthors",
  "trackArtist", "producer", "copyrightShare", "relatedShare", "year", "copyrightTotal", "relatedTotal", "explicit", "rightsStart"
];

export const TRANSFER_SHEET_COLUMNS = [
  "№",
  "Наименование (Подзаголовок)",
  "Исполнители",
  "Тип релиза",
  "Жанр",
  "Поджанр",
  "Импринт",
  "Дата выпуска",
  "Территории",
  "№",
  "TikTok / Рингтон",
  "Текст / Караоке",
  "Язык исполнения",
  "ISRC",
  "UPC",
  "ПО КОД",
  "Наименование (подзаголовок)",
  "Автор музыки",
  "Автор текста",
  "Исполнители",
  "Изготовитель фонограммы",
  "Доля авторских прав",
  "Доля смежных прав",
  "Год выпуска",
  "Общий объем авторских прав",
  "Общий объем смежных прав",
  "Explicit",
  "Начало действия прав"
] as const;

/** «ПО КОД»: our GUT code. The admin's file gets it from the register; the artist's table never shows it. */
export const TRANSFER_CODE_COLUMN = 15;

/** One track as a row of the sheet, dates as YYYY-MM-DD: both the Excel file and the table on the screen are made of these. */
export function transferSheetRow(release: CatalogTransferRelease, track: CatalogTransferTrack, r: number, t: number): Array<string | number> {
  const yes = (value: boolean) => (value ? "Да" : "Нет");
  return [
    r + 1,
    release.title,
    release.artist,
    release.type,
    release.genre,
    release.subgenre,
    release.imprint,
    release.releaseDate,
    release.territories,
    t + 1,
    track.clip,
    yes(track.hasLyrics),
    track.language,
    track.isrc,
    release.upc,
    "",
    track.title,
    track.musicAuthors,
    track.lyricsAuthors,
    track.artist,
    track.producer,
    track.copyrightShare,
    track.relatedShare,
    track.year || Number(release.releaseDate.slice(0, 4)),
    track.copyrightTotal ?? 100,
    track.relatedTotal ?? 100,
    yes(track.explicit),
    track.rightsStart || release.releaseDate
  ];
}

/** Header names, the transfer sheet's first, then those of other distributors' exports. */
const HEADER_KEYS: Array<[TransferHintField, string[]]> = [
  ["upc", ["upc", "upc код", "код upc", "ean", "штрихкод"]],
  ["isrc", ["isrc", "код isrc"]],
  ["code", ["по код", "код"]],
  ["title", ["название", "название трека", "трек", "track title", "track name", "title"]],
  ["releaseTitle", ["название релиза", "альбом", "релиз", "album", "release title"]],
  ["musicAuthors", ["автор музыки", "композитор", "music author", "composer"]],
  ["lyricsAuthors", ["автор текста", "автор слов", "lyricist", "lyrics author"]],
  ["producer", ["изготовитель фонограммы", "изготовитель", "producer"]],
  ["copyrightShare", ["доля авторских прав"]],
  ["relatedShare", ["доля смежных прав"]],
  ["year", ["год выпуска"]],
  ["copyrightTotal", ["общий объем авторских прав"]],
  ["relatedTotal", ["общий объем смежных прав"]],
  ["rightsStart", ["начало действия прав"]],
  ["explicit", ["explicit", "ненормативная лексика", "18+"]],
  ["type", ["тип релиза", "release type"]],
  ["genre", ["жанр", "genre"]],
  ["subgenre", ["поджанр", "subgenre"]],
  ["imprint", ["импринт", "лейбл", "imprint", "label"]],
  ["territories", ["территории", "territories"]],
  ["clip", ["tiktok / рингтон"]],
  ["hasLyrics", ["текст / караоке"]],
  ["language", ["язык исполнения", "язык", "language"]],
  ["releaseDate", ["дата выпуска", "оригинальная дата релиза", "дата релиза", "дата выхода", "release date"]]
];
/** These headers stand twice in the transfer sheet: first the release's, then the track's. */
const TITLE_HEADERS = ["наименование (подзаголовок)", "наименование"];
const ARTIST_HEADERS = ["исполнители", "исполнитель", "артист", "artist"];

function headerKey(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/ё/gu, "е").replace(/\s+/gu, " ");
}

function readHeader(row: string[]): Map<TransferHintField, number> {
  const keys = row.map(headerKey);
  const found = new Map<TransferHintField, number>();
  for (const [field, names] of HEADER_KEYS) {
    const col = keys.findIndex((key) => names.includes(key));
    if (col >= 0) found.set(field, col);
  }
  const columns = (names: string[]) => keys.flatMap((key, col) => (names.includes(key) ? [col] : []));
  const titles = columns(TITLE_HEADERS);
  if (titles.length > 1) found.set("releaseTitle", titles[0]);
  if (titles.length > 0) found.set("title", titles[titles.length > 1 ? 1 : 0]);
  const artists = columns(ARTIST_HEADERS);
  if (artists.length > 0) found.set("artist", artists[0]);
  if (artists.length > 1) found.set("trackArtist", artists[1]);
  return found;
}

/** The «Артист / ВК / Apple Music / Spotify» block above the table. */
function readArtistLinks(rows: string[][]): TransferArtistLinks[] {
  const vkRow = rows.findIndex((row) => headerKey(row[0]) === "вк");
  if (vkRow < 1) return [];
  const line = (name: string) => rows.find((row) => headerKey(row[0]) === name) ?? [];
  const [names, vk, apple, spotify] = [rows[vkRow - 1], rows[vkRow], line("apple music"), line("spotify")];
  const out: TransferArtistLinks[] = [];
  for (let col = 2; col < 2 + TRANSFER_MAX_ARTIST_LINKS; col += 1) {
    const name = names[col] ?? "";
    const item = { artist: /^артист( \d+)?$/iu.test(name) ? "" : name, vk: vk[col] ?? "", apple: apple[col] ?? "", spotify: spotify[col] ?? "" };
    if (item.vk || item.apple || item.spotify) out.push(item);
  }
  return out;
}

export interface SheetImport {
  releases: CatalogTransferRelease[];
  artistLinks: TransferArtistLinks[];
  /** Rows without a UPC or an ISRC. */
  skipped: number;
  /** What the artist should look at: the file contradicts itself or we filled something in. */
  warnings: string[];
}

/**
 * Rows of a sheet (pasted from Excel or read from a file) → releases grouped by UPC.
 * Uses the header row when there is one (the transfer sheet's or another export's); without
 * a header the columns are read in the transfer sheet's order, placed by where the ISRC stands.
 */
export function rowsToTransferReleases(rows: unknown[][]): SheetImport {
  const cells = rows.map((row) => (Array.isArray(row) ? Array.from(row, (cell) => (cell === null || cell === undefined ? "" : String(cell).trim())) : []));
  let headerIndex = -1;
  let map = new Map<TransferHintField, number>();
  for (let i = 0; i < Math.min(cells.length, 15); i += 1) {
    const found = readHeader(cells[i]);
    if (found.has("upc") && found.has("isrc")) {
      headerIndex = i;
      map = found;
      break;
    }
  }
  if (headerIndex < 0) {
    for (const row of cells) {
      const isrcCol = row.findIndex((cell, col) => ISRC_RE.test(cleanIsrc(cell)) && upcLooksValid(cleanUpc(row[col + 1])));
      if (isrcCol < 0) continue;
      const shift = isrcCol - SHEET_ORDER.indexOf("isrc");
      SHEET_ORDER.forEach((field, col) => field && col + shift >= 0 && map.set(field, col + shift));
      break;
    }
  }

  const byUpc = new Map<string, CatalogTransferRelease>();
  const warnings = new Set<string>();
  let skipped = 0;
  for (const row of cells.slice(headerIndex + 1)) {
    const get = (field: TransferHintField) => {
      const col = map.get(field);
      return col === undefined ? "" : row[col] ?? "";
    };
    const upc = restoreUpcZero(cleanUpc(get("upc")));
    const isrc = cleanIsrc(get("isrc"));
    if (!upc || !isrc) {
      if (row.some((cell) => cell)) skipped += 1;
      continue;
    }
    const line = {
      title: get("releaseTitle"),
      artist: get("artist"),
      type: cleanReleaseType(get("type")),
      genre: get("genre"),
      subgenre: get("subgenre"),
      imprint: get("imprint") || TRANSFER_IMPRINT,
      territories: get("territories") || TRANSFER_TERRITORIES,
      releaseDate: cleanReleaseDate(get("releaseDate")) || get("releaseDate")
    };
    let release = byUpc.get(upc);
    if (!release) {
      release = { upc, ...line, tracks: [] };
      byUpc.set(upc, release);
    } else {
      const names = { title: "названия", artist: "исполнители", type: "типы", genre: "жанры", subgenre: "поджанры", imprint: "импринты", territories: "территории", releaseDate: "даты" } as const;
      for (const field of Object.keys(names) as Array<keyof typeof names>) {
        if (!release[field]) release[field] = line[field];
        // Without a track-level artist column the difference is the track's guest, not a mistake.
        else if (line[field] && line[field] !== release[field] && (field !== "artist" || map.has("trackArtist"))) {
          warnings.add(`В релизе «${release.title || upc}» в строках разные ${names[field]}: взяли «${release[field]}».`);
        }
      }
    }
    const copyright = get("copyrightShare");
    const related = get("relatedShare");
    const copyrightTotal = get("copyrightTotal");
    const relatedTotal = get("relatedTotal");
    const start = get("rightsStart");
    release.tracks.push({
      isrc,
      title: get("title"),
      artist: get("trackArtist") || line.artist,
      producer: get("producer"),
      language: get("language") ? cleanLanguage(get("language")) : TRANSFER_LANGUAGES[0],
      clip: cleanClip(get("clip")),
      hasLyrics: explicitFlag(get("hasLyrics")),
      musicAuthors: get("musicAuthors"),
      lyricsAuthors: get("lyricsAuthors"),
      explicit: explicitFlag(get("explicit")),
      copyrightShare: copyright ? share(copyright) : 100,
      relatedShare: related ? share(related) : 100,
      copyrightTotal: copyrightTotal ? share(copyrightTotal) : 100,
      relatedTotal: relatedTotal ? share(relatedTotal) : 100,
      year: Number(get("year") || line.releaseDate.slice(0, 4)),
      rightsStart: start ? cleanReleaseDate(start) || start : line.releaseDate
    });
  }
  let guessed = 0;
  for (const release of byUpc.values()) {
    if (!release.title && release.tracks.length === 1) release.title = release.tracks[0].title;
    if (!release.type) {
      release.type = guessReleaseType(release.tracks.length);
      guessed += 1;
    }
  }
  if (guessed > 0) warnings.add(`Тип релиза не был указан (релизов: ${guessed}), поставили по числу треков.`);
  return { releases: [...byUpc.values()], artistLinks: headerIndex > 0 ? readArtistLinks(cells.slice(0, headerIndex)) : [], skipped, warnings: [...warnings] };
}

/** Tab-separated text copied from Excel or Google Sheets → rows. */
export function pastedTextToRows(value: string): string[][] {
  return value
    .replace(/\r\n?/gu, "\n")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => line.split("\t"));
}

/** A release on its way to us, for the artist's «Все релизы»: a view of the request, not a release. */
export interface TransferringRelease {
  requestId: string;
  /** «review» and «changes» only for a request that was on its way already. */
  status: CatalogTransferStatus;
  upc: string;
  title: string;
  artist: string;
  releaseDate: string;
  tracks: Array<{ title: string; artist: string; isrc: string }>;
}

const bareCode = (upc: string) => upc.replace(/\D/gu, "").replace(/^0+/u, "");

/**
 * Releases handed over to the transfer that did not arrive yet. No real release is created for them:
 * the binding from Zvonko's catalog skips a UPC that is already in the cabinet. A request sent back
 * for corrections on its way keeps its cards. `cabinetUpcs` are the codes of accepted releases only:
 * a draft with the same code is not the release that arrived.
 */
export function listTransferringReleases(requests: CatalogTransferRequest[], cabinetUpcs: Array<string | null | undefined> = []): TransferringRelease[] {
  const seen = new Set(cabinetUpcs.map((upc) => bareCode(upc ?? "")).filter(Boolean));
  const list: TransferringRelease[] = [];
  for (const request of requests) {
    const moving = request.status === "sent" || request.status === "transferring";
    const returned = (request.status === "changes" || request.status === "review") && request.history.some((event) => event.status === "sent" || event.status === "transferring");
    if (!moving && !returned) continue;
    for (const release of request.releases) {
      const code = bareCode(release.upc);
      if (!isTransferPending(release) || (code && seen.has(code))) continue;
      if (code) seen.add(code);
      list.push({
        requestId: request.id,
        status: request.status,
        upc: release.upc.trim(),
        title: release.title,
        artist: release.artist,
        releaseDate: release.releaseDate,
        tracks: release.tracks.map((track) => ({ title: track.title, artist: track.artist, isrc: track.isrc }))
      });
    }
  }
  return list;
}

/** A release that may be the one from a request under another UPC: a line of Zvonko's file or a release of the cabinet. */
export interface TransferLookalike {
  upc: string;
  title: string;
  artist: string;
  isrcs: string[];
  /** Set when it is already in the artist's cabinet. */
  releaseId?: string | null;
}

/** A title or a name without case, spaces and signs. */
export const titleKey = (value: string) => value.normalize("NFKC").toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}\p{N}]+/gu, "");
const artistKeys = (value: string) => value.split(/,|&|;|\bfeat\.?|\bft\.?/iu).map(titleKey).filter(Boolean);

/**
 * The likely matches for a release whose UPC was not found. The title must agree together with a
 * recording or the artist; with another title every recording must agree. A single shares its ISRC
 * with the album it is on, so one common recording alone says nothing.
 */
export function findTransferLookalikes(release: CatalogTransferRelease, candidates: TransferLookalike[]): TransferLookalike[] {
  const isrcs = new Set(release.tracks.map((track) => track.isrc).filter(Boolean));
  const artists = new Set(artistKeys(release.artist));
  const scored = candidates.flatMap((item) => {
    if (bareCode(item.upc) === bareCode(release.upc)) return [];
    const common = item.isrcs.filter((isrc) => isrcs.has(isrc)).length;
    const allSame = common > 0 && common === isrcs.size && common === new Set(item.isrcs).size;
    const sameTitle = titleKey(release.title) !== "" && titleKey(item.title) === titleKey(release.title);
    const sameArtist = artistKeys(item.artist).some((name) => artists.has(name));
    if (!allSame && !(sameTitle && (common > 0 || sameArtist))) return [];
    return [{ item, score: Number(allSame) * 4 + Number(sameTitle) * 2 + Number(common > 0) }];
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, 3).map(({ item }) => item);
}

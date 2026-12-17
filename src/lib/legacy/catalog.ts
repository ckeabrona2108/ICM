/**
 * ICECREAMMUSIC LEGACY — the achievement catalog. The single source of achievement definitions for the
 * server (engine, sync, backfill, Telegram) and the interface. Pure data: no code is ever read from the
 * database; conditions are evaluated by the fixed handler registry in engine.ts.
 *
 * Adding an achievement: append a row below with the next stable id, a condition built
 * from an existing metric (or a new metric in metrics-artist.ts / metrics-partner.ts), a glyph from
 * emblem-glyphs, and run `npm test` — catalog.test.ts validates the row. Nothing else changes.
 */
import { OWN_LABEL, ownLabelDescription } from "./unlocks";
import { rarityForXp, RARITY_STYLES } from "./rarity";
import type { AchievementDefinition, Condition, ConditionType, LegacyModule, OwnerType } from "./types";

const CREATED_AT = "2026-12-15";

const m = (metric: string, target: number, type: ConditionType = "threshold"): Condition => ({ kind: "metric", type, metric, target });
const all = (...of: Condition[]): Condition => ({ kind: "all", type: "combined", of });
const collection = (count: number): Condition => ({ kind: "collection", type: "collection", count });

interface RowOptions {
  titleEn?: string;
  unit?: string;
  secret?: boolean;
  secretHint?: string;
  private?: boolean;
  modules?: LegacyModule[];
  unlocked?: string;
}

/** [id, slug, title, description, xp, category, condition, glyph[:badge], art, options] */
type Row = [string, string, string, string, number, string, Condition, string, string, RowOptions?];

function ownLabel(owner: OwnerType): Row {
  return [
    OWN_LABEL.achievementIds[owner], "own-label", "Свой лейбл", ownLabelDescription(OWN_LABEL.defaultThreshold),
    1500, owner === "ARTIST" ? "pro_tools" : "partner_distribution",
    m(OWN_LABEL.metric, OWN_LABEL.defaultThreshold), owner === "ARTIST" ? "imprint:IMPRINT" : "imprintStudio:IMPRINT", "Коронованная золотая пластинка", {
      titleEn: "Own Label",
      unit: "прослушиваний",
      modules: ["analytics", "releases", ...(owner === "PARTNER" ? ["partner_accounts" as const] : [])],
      unlocked: "Твоя музыка заслуживает собственного имени. Теперь тебе доступна возможность использовать собственный музыкальный импринт"
    }
  ];
}

export const CATEGORY_LABELS: Record<string, string> = {
  first_steps: "Первые шаги",
  discography: "Дискография",
  streams: "Прослушивания и популярность",
  growth: "Рост и динамика",
  finance: "Финансы",
  international: "Международная карьера",
  promotion: "Продвижение",
  collaboration: "Коллаборации",
  pro_tools: "Профессиональные инструменты",
  heritage: "Наследие",
  secret: "Секретные достижения",
  partner_start: "Начало партнёрской карьеры",
  partner_orders: "Клиенты и заказы",
  partner_projects: "Рабочие проекты",
  partner_distribution: "Дистрибуция клиентов",
  partner_attraction: "Привлечение артистов",
  partner_reputation: "Репутация и наследие",
  partner_connect: "Partner Connect"
};

const tenure = (days: number): Condition => all(m("tenure.days", days, "duration"), m("releases.released", 1, "cumulative"));
const partnerTenure = (days: number, projects: number): Condition =>
  all(m("partner.tenure_days", days, "duration"), m("partner.projects_completed", projects, "cumulative"));

const R = { modules: ["releases"] as LegacyModule[] };
const S = { modules: ["analytics"] as LegacyModule[], unit: "прослушиваний" };
const T = { modules: ["analytics_tracks"] as LegacyModule[], unit: "прослушиваний" };
const G = { modules: ["geography"] as LegacyModule[] };
const F = { modules: ["finance"] as LegacyModule[], unit: "₽", private: true };

const ARTIST_ROWS: Row[] = [
  // 1. Первые шаги
  ["A001", "first-step", "Первый шаг", "Зарегистрировать аккаунт артиста", 10, "first_steps", m("account.exists", 1, "single_event"), "door", "Приоткрытая дверь студии, из щели — луч света в форме ноты", { modules: ["core"] }],
  ["A002", "who-am-i", "Кто я", "Заполнить профиль артиста: аватар, страна и хотя бы одна ссылка", 25, "first_steps", m("profile.complete", 1, "single_event"), "card", "Карточка артиста с силуэтом и звездой в углу", { modules: ["core"] }],
  ["A003", "mic-on", "Микрофон включён", "Создать первый черновик релиза", 25, "first_steps", m("releases.any", 1, "single_event"), "mic", "Студийный микрофон с загоревшимся индикатором", R],
  ["A004", "starting-point", "Отправная точка", "Впервые отправить релиз на модерацию", 50, "first_steps", m("releases.submitted", 1, "single_event"), "plane", "Бумажный самолётик из нотного листа", R],
  ["A005", "green-light", "Зелёный свет", "Получить первое одобрение релиза", 50, "first_steps", m("releases.approved", 1, "single_event"), "check", "Светофор, в котором горит галочка", R],
  ["A006", "debut", "Дебют", "Выпустить первый релиз", 150, "first_steps", m("releases.released", 1, "single_event"), "vinyl:★", "Первая виниловая пластинка с маленькой звездой", R],
  ["A007", "on-air", "В эфире", "Подтверждённое появление одного релиза на 10 площадках", 100, "first_steps", m("release.platforms_max", 10), "antenna:10", "Антенна, излучающая десять колец", { modules: ["platform_links"], unit: "площадок" }],
  ["A008", "first-listener", "Первый слушатель", "Получить первое подтверждённое прослушивание", 25, "first_steps", m("streams.total", 1, "single_event"), "ear", "Ухо из звуковой волны", S],
  ["A009", "connected", "На связи", "Создать первую смарт-ссылку", 25, "first_steps", m("smartlinks.count", 1, "single_event"), "link", "Две звеньевые ноты, сцепленные в цепь", { modules: ["smart_links"] }],
  ["A010", "always-near", "Всегда рядом", "Подключить Telegram-бота ICECREAMMUSIC", 25, "first_steps", m("telegram.linked", 1, "single_event"), "chat", "Облачко диалога с бумажным самолётиком", { modules: ["telegram"] }],
  // 2. Дискография
  ["A011", "second-round", "Второй раунд", "Выпустить 2 релиза", 50, "discography", m("releases.released", 2, "cumulative"), "stack:2", "Две пластинки, сдвинутые веером", { ...R, unit: "релизов" }],
  ["A012", "trilogy", "Трилогия", "Выпустить 3 релиза", 75, "discography", m("releases.released", 3, "cumulative"), "stack:3", "Три пластинки веером", { ...R, unit: "релизов" }],
  ["A013", "five", "Пятёрка", "Выпустить 5 релизов", 100, "discography", m("releases.released", 5, "cumulative"), "stack:5", "Стопка из пяти пластинок", { ...R, unit: "релизов" }],
  ["A014", "ten", "Десятка", "Выпустить 10 релизов", 250, "discography", m("releases.released", 10, "cumulative"), "stack:10", "Стопка пластинок с цифрой 10 на верхней", { ...R, unit: "релизов" }],
  ["A015", "music-archive", "Музыкальный архив", "Выпустить 25 релизов", 500, "discography", m("releases.released", 25, "cumulative"), "stack:25", "Архивный ящик с пластинками", { ...R, unit: "релизов" }],
  ["A016", "music-factory", "Фабрика музыки", "Выпустить 50 релизов", 1000, "discography", m("releases.released", 50, "cumulative"), "factory:50", "Фабрика, из трубы которой выходят ноты", { ...R, unit: "релизов" }],
  ["A017", "hundred", "Сотня", "Выпустить 100 релизов", 2500, "discography", m("releases.released", 100, "cumulative"), "stack:100", "Золотая башня пластинок", { ...R, unit: "релизов" }],
  ["A018", "endless-discography", "Бесконечная дискография", "Выпустить 250 релизов", 5000, "discography", m("releases.released", 250, "cumulative"), "infinity:250", "Лента пластинок, свёрнутая в знак бесконечности", { ...R, unit: "релизов" }],
  ["A019", "solo", "Сольный выход", "Выпустить первый сингл", 50, "discography", m("released.singles", 1, "single_event"), "note", "Одиночная нота на прожекторе", R],
  ["A020", "mini-story", "Мини-история", "Выпустить первый EP", 150, "discography", m("released.eps", 1, "single_event"), "disc:EP", "Компакт-диск с надписью EP", R],
  ["A021", "big-chapter", "Большая глава", "Выпустить первый альбом", 250, "discography", m("released.albums", 1, "single_event"), "album", "Раскрытый альбом-книга с пластинкой", R],
  ["A022", "album-era", "Альбомная эпоха", "Выпустить 5 альбомов", 750, "discography", m("released.albums", 5, "cumulative"), "album:5", "Полка из пяти альбомов", { ...R, unit: "альбомов" }],
  ["A023", "double-strike", "Двойной удар", "Выпустить 2 релиза за один календарный месяц", 100, "discography", m("released.max_in_month", 2, "period_result"), "calendar:×2", "Лист календаря с двумя отметками", { ...R, unit: "релизов за месяц" }],
  ["A024", "new-era", "Новая эра", "Выпустить альбом из 15 и более треков", 400, "discography", m("released.max_album_tracks", 15), "album:15", "Альбом с пятнадцатью дорожками-лучами", { ...R, unit: "треков" }],
  ["A025", "sound-collector", "Коллекционер звука", "Иметь 100 уникальных выпущенных треков", 1000, "discography", m("tracks.unique_released", 100, "unique_count"), "note:100", "Ноты, сложенные в мозаику-сотню", { ...R, unit: "треков" }],
  // 3. Прослушивания и популярность
  ["A026", "first-100", "Первые 100", "Набрать 100 прослушиваний", 50, "streams", m("streams.total", 100, "cumulative"), "wave:100", "Короткая звуковая волна с числом 100", S],
  ["A027", "thousand-ears", "Тысяча ушей", "Набрать 1 000 прослушиваний", 100, "streams", m("streams.total", 1000, "cumulative"), "ear:1K", "Ухо в кольце из звуковых волн", S],
  ["A028", "own-audience", "Своя аудитория", "Набрать 5 000 прослушиваний", 150, "streams", m("streams.total", 5000, "cumulative"), "people:5K", "Силуэты слушателей у сцены", S],
  ["A029", "first-breakthrough", "Первый прорыв", "Набрать 10 000 прослушиваний", 250, "streams", m("streams.total", 10000, "cumulative"), "wave:10K", "Волна, пробивающая стену", S],
  ["A030", "on-air-lips", "На слуху", "Набрать 25 000 прослушиваний", 300, "streams", m("streams.total", 25000, "cumulative"), "wave:25K", "Волна, расходящаяся кругами", S],
  ["A031", "fifty", "Полтинник", "Набрать 50 000 прослушиваний", 500, "streams", m("streams.total", 50000, "cumulative"), "vinyl:50K", "Серебряная пластинка", S],
  ["A032", "hundred-k", "Сто тысяч", "Набрать 100 000 прослушиваний", 750, "streams", m("streams.total", 100000, "cumulative"), "vinyl:100K", "Платиновая пластинка с бликом", S],
  ["A033", "big-wave", "Большая волна", "Набрать 250 000 прослушиваний", 1000, "streams", m("streams.total", 250000, "cumulative"), "wave:250K", "Большая волна с гребнем из нот", S],
  ["A034", "half-million", "Полмиллиона", "Набрать 500 000 прослушиваний", 1500, "streams", m("streams.total", 500000, "cumulative"), "vinyl:500K", "Половина золотого диска, вторая половина кристальная", S],
  ["A035", "millionaire", "Миллионер", "Набрать 1 000 000 прослушиваний", 2500, "streams", m("streams.total", 1000000, "cumulative"), "vinyl:1M", "Золотая пластинка с кристаллом в центре", S],
  ["A036", "double-million", "Двойной миллион", "Набрать 2 000 000 прослушиваний", 2500, "streams", m("streams.total", 2000000, "cumulative"), "vinyl:2M", "Две золотые пластинки, наложенные друг на друга", S],
  ["A037", "mass-sound", "Массовое звучание", "Набрать 5 000 000 прослушиваний", 5000, "streams", m("streams.total", 5000000, "cumulative"), "wave:5M", "Стадион, над которым поднимается волна", S],
  ["A038", "megastar", "Мегазвезда", "Набрать 10 000 000 прослушиваний", 5000, "streams", m("streams.total", 10000000, "cumulative"), "star:10M", "Звезда-пластинка с лучами-эквалайзером", S],
  ["A039", "voice-of-generation", "Голос поколения", "Набрать 50 000 000 прослушиваний", 10000, "streams", m("streams.total", 50000000, "cumulative"), "mic:50M", "Золотой микрофон, окружённый звуковыми волнами", S],
  ["A040", "immortal-hit", "Бессмертный хит", "Набрать 100 000 000 прослушиваний", 10000, "streams", m("streams.total", 100000000, "cumulative"), "infinity:100M", "Мифическая пластинка с символом бесконечности", S],
  ["A041", "local-hit", "Локальный хит", "Один трек набрал 10 000 прослушиваний", 250, "streams", m("streams.track_max", 10000), "flame:10K", "Пламя над одной дорожкой", T],
  ["A042", "hitmaker", "Хитмейкер", "Один трек набрал 100 000 прослушиваний", 750, "streams", m("streams.track_max", 100000), "flame:100K", "Пламя, вырывающееся из пластинки", T],
  ["A043", "viral", "Вирус", "Один трек набрал 1 000 000 прослушиваний", 2500, "streams", m("streams.track_max", 1000000), "flame:1M", "Расходящиеся от ноты волны-копии", T],
  ["A044", "triple-hit", "Тройной хит", "Три разных трека набрали по 100 000 прослушиваний", 1500, "streams", m("tracks.over_100k", 3, "unique_count"), "flame:×3", "Три языка пламени", { ...T, unit: "треков" }],
  ["A045", "king-of-discography", "Король дискографии", "10 разных треков набрали по 100 000 прослушиваний", 5000, "streams", m("tracks.over_100k", 10, "unique_count"), "crown:10", "Корона из десяти пластинок", { ...T, unit: "треков" }],
  // 4. Рост и динамика
  ["A046", "rising", "На подъёме", "Рост прослушиваний за месяц на 25% при минимуме 500 в предыдущем месяце", 150, "growth", m("growth.month25", 1, "growth"), "arrow", "Стрелка вверх из столбиков эквалайзера", { modules: ["analytics"] }],
  ["A047", "rocket", "Ракета", "Побить свой недельный рекорд, набрав минимум 1 000 прослушиваний за неделю", 250, "growth", m("growth.week_record", 1, "period_result"), "rocket", "Ракета, оставляющая звуковую волну вместо дыма", { modules: ["analytics"] }],
  ["A048", "turbo", "Турборежим", "Удвоить месячные прослушивания при прошлом месяце от 1 000", 400, "growth", m("growth.month_x2", 1, "growth"), "rocket:×2", "Ракета с двумя соплами", { modules: ["analytics"] }],
  ["A049", "big-leap", "Большой скачок", "Утроить месячные прослушивания при прошлом месяце от 1 000", 750, "growth", m("growth.month_x3", 1, "growth"), "arrow:×3", "Тройная стрелка-скачок", { modules: ["analytics"] }],
  ["A050", "steady-growth", "Стабильный рост", "Рост прослушиваний 3 месяца подряд при минимуме 500 в месяц", 250, "growth", m("growth.streak500", 3, "sequence"), "stairs:3", "Три ступени из столбиков", { modules: ["analytics"], unit: "месяцев" }],
  ["A051", "no-brakes", "Без тормозов", "Рост прослушиваний 6 месяцев подряд при минимуме 1 000 в месяц", 750, "growth", m("growth.streak1000", 6, "sequence"), "stairs:6", "Шесть ступеней, уходящих в небо", { modules: ["analytics"], unit: "месяцев" }],
  ["A052", "golden-week", "Золотая неделя", "Набрать 10 000 прослушиваний за одну неделю", 400, "growth", m("streams.best_week", 10000, "period_result"), "calendar:7", "Золотая неделя-лента из семи дней", S],
  ["A053", "month-of-triumph", "Месяц триумфа", "Набрать 100 000 прослушиваний за один месяц", 1000, "growth", m("streams.best_month", 100000, "period_result"), "trophy", "Кубок с лавровым венком из нот", S],
  ["A054", "phoenix", "Феникс", "Выпустить новый релиз после перерыва не менее 365 дней", 500, "growth", m("releases.max_gap_days", 365, "comeback"), "phoenix", "Огненная птица, поднимающаяся над виниловой пластинкой", { ...R, unit: "дней перерыва" }],
  ["A055", "second-wind", "Второе дыхание", "Трек старше 180 дней набрал 10 000 прослушиваний за календарный месяц", 400, "growth", m("tracks.old_month_max", 10000, "period_result"), "wind", "Порыв ветра, поднимающий старую пластинку", T],
  // 5. Финансы — приватные по умолчанию
  ["A056", "first-income", "Первый доход", "Получить первые подтверждённые роялти", 50, "finance", m("finance.royalty_rub", 0.01, "single_event"), "coin", "Монета-пластинка", { ...F, unit: "" }],
  ["A057", "first-thousand", "Первая тысяча", "Заработать 1 000 ₽", 75, "finance", m("finance.royalty_rub", 1000, "cumulative"), "coin:1K", "Монета с гравировкой ноты", F],
  ["A058", "music-pays", "Музыка платит", "Заработать 5 000 ₽", 150, "finance", m("finance.royalty_rub", 5000, "cumulative"), "coins:5K", "Столбик монет-пластинок", F],
  ["A059", "first-capital", "Первый капитал", "Заработать 10 000 ₽", 250, "finance", m("finance.royalty_rub", 10000, "cumulative"), "coins:10K", "Три столбика монет", F],
  ["A060", "golden-balance", "Золотой баланс", "Заработать 50 000 ₽", 500, "finance", m("finance.royalty_rub", 50000, "cumulative"), "bars:50K", "Золотой слиток с нотой", F],
  ["A061", "six-figures", "Шестизначное число", "Заработать 100 000 ₽", 750, "finance", m("finance.royalty_rub", 100000, "cumulative"), "bars:100K", "Два слитка крест-накрест", F],
  ["A062", "music-capital", "Музыкальный капитал", "Заработать 500 000 ₽", 1500, "finance", m("finance.royalty_rub", 500000, "cumulative"), "bars:500K", "Пирамида слитков", F],
  ["A063", "golden-artist", "Золотой артист", "Заработать 1 000 000 ₽", 2500, "finance", m("finance.royalty_rub", 1000000, "cumulative"), "crown:1M₽", "Золотая корона на монете", F],
  ["A064", "sound-empire", "Империя звука", "Заработать 10 000 000 ₽", 10000, "finance", m("finance.royalty_rub", 10000000, "cumulative"), "crown:10M₽", "Корона над башней слитков", F],
  ["A065", "first-payout", "Первая выплата", "Получить первую успешно завершённую выплату", 150, "finance", m("payouts.paid", 1, "single_event"), "banknote", "Купюра, свёрнутая в форме ноты", { modules: ["payouts"], private: true }],
  // 6. Международная карьера
  ["A066", "home-lands", "Родные края", "100 прослушиваний в одной стране", 50, "international", m("geo.max_country", 100), "pin", "Метка на карте с нотой внутри", { ...G, unit: "прослушиваний" }],
  ["A067", "no-borders", "Без границ", "По 100 прослушиваний в 3 странах", 150, "international", m("geo.countries100", 3, "unique_count"), "globe:3", "Стилизованная планета с музыкальными орбитами", { ...G, unit: "стран" }],
  ["A068", "traveller", "Путешественник", "По 100 прослушиваний в 10 странах", 250, "international", m("geo.countries100", 10, "unique_count"), "compass:10", "Компас, стрелка которого — нота", { ...G, unit: "стран" }],
  ["A069", "global-sound", "Глобальный звук", "По 100 прослушиваний в 25 странах", 500, "international", m("geo.countries100", 25, "unique_count"), "globe:25", "Глобус в кольце звуковой волны", { ...G, unit: "стран" }],
  ["A070", "world-citizen", "Гражданин мира", "По 100 прослушиваний в 50 странах", 1000, "international", m("geo.countries100", 50, "unique_count"), "globe:50", "Глобус с паспортным штампом", { ...G, unit: "стран" }],
  ["A071", "worldwide", "Worldwide", "По 100 прослушиваний в 100 странах", 5000, "international", m("geo.countries100", 100, "unique_count"), "globe:100", "Планета, опоясанная сотней огней", { ...G, unit: "стран" }],
  ["A072", "euro-tour", "Европейский тур", "По 100 прослушиваний в 5 странах Европы", 250, "international", m("geo.europe100", 5, "unique_count"), "stars:EU", "Кольцо из звёзд-нот", { ...G, unit: "стран" }],
  ["A073", "over-ocean", "За океаном", "1 000 прослушиваний в Северной или Южной Америке", 250, "international", m("geo.americas", 1000), "ocean", "Волна океана, над которой летит нота", { ...G, unit: "прослушиваний" }],
  ["A074", "east-wind", "Восточный ветер", "1 000 прослушиваний в Азии", 250, "international", m("geo.asia", 1000), "wind:E", "Восточный ветер, несущий лепестки-ноты", { ...G, unit: "прослушиваний" }],
  ["A075", "planet-listens", "Планета слушает", "По 1 000 прослушиваний в 6 регионах мира", 2500, "international", m("geo.regions1000", 6, "unique_count"), "globe:6", "Планета из шести сегментов-континентов", { ...G, unit: "регионов" }],
  // 7. Продвижение
  ["A076", "marketer", "Маркетолог", "Создать первую действительную промокампанию", 50, "promotion", m("promo.campaigns", 1, "single_event"), "megaphone", "Мегафон, из которого вылетают ноты", { modules: ["promo_campaigns"] }],
  ["A077", "pitcher", "Питчер", "Впервые отправить релиз на питчинг", 50, "promotion", m("promo.pitches", 1, "single_event"), "plane:P", "Самолётик, летящий к плейлисту", { modules: ["pitching"] }],
  ["A078", "in-playlist", "В плейлисте", "Получить подтверждённое размещение в плейлисте", 250, "promotion", m("playlists.placements", 1, "single_event"), "playlist", "Список дорожек, одна подсвечена", { modules: ["playlists"] }],
  ["A079", "editors-choice", "Выбор редакции", "Попасть в подтверждённый редакторский плейлист", 750, "promotion", m("playlists.editorial", 1, "single_event"), "playlist:★", "Плейлист с редакторской печатью", { modules: ["editorial_playlists"] }],
  ["A080", "playlist-star", "Playlist Star", "Попасть в 5 разных редакторских плейлистов", 2500, "promotion", m("playlists.editorial", 5, "unique_count"), "star:5", "Звезда из пяти плейлистов", { modules: ["editorial_playlists"], unit: "плейлистов" }],
  ["A081", "snippet-maker", "Сниппетмейкер", "Создать первый сниппет", 50, "promotion", m("snippets.count", 1, "single_event"), "film", "Кадр плёнки с волной", { modules: ["snippets_saved"] }],
  ["A082", "video-factory", "Видеофабрика", "Создать 10 уникальных сниппетов", 150, "promotion", m("snippets.count", 10, "unique_count"), "film:10", "Катушка плёнки с десятью кадрами", { modules: ["snippets_saved"], unit: "сниппетов" }],
  ["A083", "smart-link-pro", "Smart Link Pro", "Смарт-ссылки для 10 разных релизов", 150, "promotion", m("smartlinks.releases", 10, "unique_count"), "link:10", "Цепь из десяти звеньев-нот", { modules: ["smart_links"], unit: "релизов" }],
  ["A084", "attention-magnet", "Магнит внимания", "1 000 уникальных переходов по смарт-ссылкам", 250, "promotion", m("smartlinks.visitors", 1000, "unique_count"), "magnet:1K", "Магнит, притягивающий ноты", { modules: ["smart_links"], unit: "переходов" }],
  ["A085", "spotlight", "Центр внимания", "10 000 уникальных переходов по смарт-ссылкам", 750, "promotion", m("smartlinks.visitors", 10000, "unique_count"), "spotlight:10K", "Луч прожектора на сцене", { modules: ["smart_links"], unit: "переходов" }],
  // 8. Коллаборации
  ["A086", "handshake", "Рукопожатие", "Выпустить первый совместный трек", 100, "collaboration", m("collab.tracks", 1, "single_event"), "hands", "Рукопожатие, объединённое звуковой волной", R],
  ["A087", "duet", "Дуэт", "Выпустить 3 совместных трека", 150, "collaboration", m("collab.tracks", 3, "cumulative"), "mic:×2", "Два микрофона, склонённые друг к другу", { ...R, unit: "треков" }],
  ["A088", "team-player", "Командный игрок", "Выпустить треки с 5 разными артистами", 250, "collaboration", m("collab.artists", 5, "unique_count"), "people:5", "Пять силуэтов в круге", { ...R, unit: "артистов" }],
  ["A089", "music-family", "Музыкальная семья", "Выпустить треки с 10 разными артистами", 500, "collaboration", m("collab.artists", 10, "unique_count"), "tree:10", "Генеалогическое дерево из нот", { ...R, unit: "артистов" }],
  ["A090", "intl-union", "Международный союз", "Выпустить трек с артистом из другой страны", 400, "collaboration", m("collab.foreign", 1, "single_event"), "bridge", "Мост между двумя полушариями", { modules: ["collab_countries"] }],
  ["A091", "all-stars", "All Stars", "Выпустить трек с 5 и более исполнителями", 500, "collaboration", m("collab.max_performers", 5), "stars:5", "Пять звёзд на одной сцене", { ...R, unit: "исполнителей" }],
  ["A092", "backstage", "За кулисами", "Первый подтверждённый кредит автора или продюсера чужого релиза", 100, "collaboration", m("credits.foreign", 1, "single_event"), "curtain", "Кулиса, из-за которой видна консоль", { modules: ["collab_credits"] }],
  ["A093", "sound-architect", "Архитектор звука", "Участвовать в создании 10 выпущенных чужих треков", 500, "collaboration", m("credits.foreign", 10, "unique_count"), "compass:A", "Чертёжный циркуль, рисующий волну", { modules: ["collab_credits"], unit: "треков" }],
  ["A094", "creative-union", "Творческий союз", "Завершить первый проект с партнёром ICECREAMMUSIC", 150, "collaboration", m("projects.completed_as_client", 1, "single_event"), "hands:P", "Две руки над пультом", { modules: ["partner_projects"] }],
  ["A095", "music-community", "Музыкальное сообщество", "Завершить проекты с 10 разными партнёрами", 750, "collaboration", m("projects.partners", 10, "unique_count"), "people:10", "Круг из десяти студийных огней", { modules: ["partner_projects"], unit: "партнёров" }],
  // 9. Профессиональные инструменты
  ["A096", "clean-sound", "Чистый звук", "Пройти первую автоматическую проверку релиза", 50, "pro_tools", m("event.release_check_passed", 1, "single_event"), "wave:✓", "Волна, перечёркнутая галочкой", { modules: ["release_check_events"] }],
  ["A097", "no-remarks", "Без замечаний", "Выпустить первый релиз без возврата на доработку", 75, "pro_tools", m("releases.clean", 1, "single_event"), "shield", "Щит с чистой волной", R],
  ["A098", "pro-approach", "Профессиональный подход", "Выпустить 10 релизов подряд без возврата на доработку", 250, "pro_tools", m("releases.clean_streak", 10, "sequence"), "shield:10", "Щит с десятью насечками", { ...R, unit: "релизов подряд" }],
  ["A099", "words-matter", "Слова имеют значение", "Добавить первый текст песни", 25, "pro_tools", m("lyrics.tracks", 1, "single_event"), "page", "Нотный лист со строками текста", { modules: ["lyrics"] }],
  ["A100", "karaoke-master", "Караоке-мастер", "Добавить первый синхронизированный TTML-текст", 100, "pro_tools", m("ttml.tracks", 1, "single_event"), "page:TT", "Строки текста, подсвеченные по слогам", { modules: ["lyrics"] }],
  ["A101", "voice-in-detail", "Голос в деталях", "Синхронизированные тексты у 10 уникальных треков", 250, "pro_tools", m("ttml.tracks", 10, "unique_count"), "page:10", "Стопка страниц с бегущей подсветкой", { modules: ["lyrics"], unit: "треков" }],
  ["A102", "ai-explorer", "AI Explorer", "Впервые получить успешный AI-анализ трека", 50, "pro_tools", m("ai.track_analyses", 1, "single_event"), "spark", "Искра нейросети над волной", { modules: ["ai_reports"] }],
  ["A103", "analytic-mind", "Аналитический ум", "Получить первый персональный AI-отчёт о карьере", 50, "pro_tools", m("ai.career_reports", 1, "single_event"), "spark:R", "Искра над графиком", { modules: ["ai_reports"] }],
  ["A104", "studio-to-stage", "От студии до сцены", "Выпустить релиз из рабочего проекта ICECREAMMUSIC Partners", 250, "pro_tools", m("releases.from_project", 1, "single_event"), "stage", "Сцена, к которой ведёт студийный кабель", { modules: ["partner_projects"] }],
  ["A105", "glaze-artist", "GLAZE Artist", "Активировать первую действительную лицензию GLAZE", 100, "pro_tools", m("glaze.activations", 1, "single_event"), "drop", "Глазурная капля на пластинке", { modules: ["glaze_activations"] }],
  // 10. Наследие
  ["A106", "first-month", "Первый месяц", "30 дней на платформе и хотя бы один выпущенный релиз", 50, "heritage", tenure(30), "calendar:30", "Лист календаря с нотой", { modules: ["releases"], unit: "дней" }],
  ["A107", "creative-quarter", "Квартал творчества", "3 месяца на платформе и хотя бы один выпущенный релиз", 100, "heritage", tenure(91), "calendar:Q", "Три листа календаря", { modules: ["releases"], unit: "дней" }],
  ["A108", "half-year", "Полгода в игре", "6 месяцев на платформе и хотя бы один выпущенный релиз", 150, "heritage", tenure(182), "hourglass:6", "Песочные часы, наполовину пересыпанные", { modules: ["releases"], unit: "дней" }],
  ["A109", "first-year", "Первый год", "1 год на платформе и хотя бы один выпущенный релиз", 300, "heritage", tenure(365), "laurel:1", "Лавровое кольцо с цифрой 1", { modules: ["releases"], unit: "дней" }],
  ["A110", "old-timer", "Старожил", "2 года на платформе и хотя бы один выпущенный релиз", 500, "heritage", tenure(730), "laurel:2", "Двойное лавровое кольцо", { modules: ["releases"], unit: "дней" }],
  ["A111", "deep-roots", "Глубокие корни", "3 года на платформе и хотя бы один выпущенный релиз", 750, "heritage", tenure(1095), "tree", "Дерево с корнями-проводами", { modules: ["releases"], unit: "дней" }],
  ["A112", "legacy", "Наследие", "5 лет на платформе и хотя бы один выпущенный релиз", 2500, "heritage", tenure(1826), "monument", "Музыкальный монумент с фирменной эмблемой ICECREAMMUSIC", { modules: ["releases"], unit: "дней" }],
  ["A113", "eternity", "Вечность", "10 лет на платформе и хотя бы один выпущенный релиз", 5000, "heritage", tenure(3652), "infinity", "Бесконечная петля из пластинок", { modules: ["releases"], unit: "дней" }],
  ["A114", "undying-fire", "Неугасающий огонь", "Хотя бы один релиз в каждом из 4 последовательных календарных кварталов", 750, "heritage", m("releases.quarter_streak", 4, "sequence"), "flame:4Q", "Пламя из четырёх языков-кварталов", { ...R, unit: "кварталов" }],
  ["A115", "career-in-numbers", "Карьера в цифрах", "Получить 100 других достижений Artist Legacy", 5000, "heritage", collection(100), "book:100", "Книга-летопись с золотым обрезом", { modules: ["core"], unit: "достижений" }],
  // 11. Секретные
  ["A116", "night-shift", "Ночная смена", "Сохранить черновик между 00:00 и 04:00 по своему времени", 0, "secret", m("event.night_draft", 1, "secret_event"), "moon", "Полумесяц, звёзды и студийный микрофон", { secret: true, secretHint: "Иногда музыка приходит, когда все спят.", modules: ["user_timezone"] }],
  ["A117", "ice-heart", "Ледяное сердце", "Выпустить релиз 1 января", 150, "secret", m("releases.jan1", 1, "secret_event"), "heart", "Прозрачное ледяное сердце с музыкальным символом", { secret: true, secretHint: "Особенная дата в календаре.", modules: ["releases"] }],
  ["A118", "special-day", "Особенный день", "Выпустить релиз в годовщину регистрации", 150, "secret", m("releases.anniversary", 1, "secret_event"), "cake", "Торт-пластинка со свечой", { secret: true, secretHint: "Этот день важен только для тебя.", modules: ["registration_date"] }],
  ["A119", "ghost", "Призрак", "Вернуться в кабинет после 180 дней подтверждённого отсутствия", 100, "secret", m("presence.ghost", 1, "secret_event"), "ghost", "Призрак в наушниках", { secret: true, secretHint: "Возвращаться — тоже искусство.", modules: ["presence_tracking"] }],
  ["A120", "icecream-secret", "ICECREAM Secret", "Обнаружить скрытую фирменную пасхалку в интерфейсе", 250, "secret", m("event.easter_egg", 1, "secret_event"), "cone", "Рожок мороженого с пластинкой вместо шарика", { secret: true, secretHint: "Внимательный взгляд что-нибудь найдёт.", modules: ["easter_egg"] }],
  ownLabel("ARTIST")
];

const P = (modules: LegacyModule[], unit = ""): RowOptions => ({ modules, unit });

const PARTNER_ROWS: Row[] = [
  // 1. Начало партнёрской карьеры
  ["P001", "insider", "Свой человек", "Получить действительный статус партнёра ICECREAMMUSIC", 50, "partner_start", m("partner.active", 1, "single_event"), "key", "Ключ с бородкой в форме ноты", P(["partner_accounts"])],
  ["P002", "verified", "Проверенный", "Успешно пройти ручную проверку партнёра", 100, "partner_start", m("partner.reviewed", 1, "single_event"), "shield:✓", "Щит с печатью проверки", P(["partner_showcases"])],
  ["P003", "opening", "Открытие", "Опубликовать первую витрину", 100, "partner_start", m("partner.showcase_published", 1, "single_event"), "store", "Витрина студии с поднятыми жалюзи", P(["partner_showcases"])],
  ["P004", "business-starts", "Бизнес начинается", "Опубликовать первую услугу", 50, "partner_start", m("partner.services", 1, "single_event"), "briefcase", "Кейс с нотой на замке", P(["partner_showcases"])],
  ["P005", "pro-showcase", "Профессиональная витрина", "Заполнить все обязательные и рекомендованные поля витрины", 100, "partner_start", m("partner.profile_complete", 1, "single_event"), "card:PRO", "Карточка бренда в рамке", P(["partner_showcases"])],
  ["P006", "something-to-show", "Есть что показать", "Опубликовать первую работу в портфолио", 50, "partner_start", m("partner.portfolio", 1, "single_event"), "gallery", "Рамка с пластинкой внутри", P(["partner_showcases"])],
  ["P007", "portfolio-pro", "Портфолио PRO", "Опубликовать 10 работ в портфолио", 150, "partner_start", m("partner.portfolio", 10, "unique_count"), "gallery:10", "Галерея из десяти рамок", P(["partner_showcases"], "работ")],
  ["P008", "studio-ready", "Студия готова", "Опубликовать первую студию звукозаписи", 100, "partner_start", m("partner.studio", 1, "single_event"), "door:REC", "Дверь студии с табличкой REC", P(["partner_studio"])],
  ["P009", "all-rounder", "Универсальный солдат", "Опубликовать услуги в 3 разных категориях", 150, "partner_start", m("partner.service_categories", 3, "unique_count"), "gear:3", "Три шестерёнки-ноты", P(["partner_showcases"], "категорий")],
  ["P010", "first-contact", "Первый контакт", "Получить первую подтверждённую заявку", 50, "partner_start", m("partner.requests_confirmed", 1, "single_event"), "inbox", "Входящий конверт с нотой", P(["partner_requests"])],
  // 2. Клиенты и заказы (заказ завершён = заявка закрыта и клиент сам утвердил финальный мастер)
  ["P011", "first-take", "Первый дубль", "Завершить первый подтверждённый заказ", 100, "partner_orders", m("partner.orders_completed", 1, "single_event"), "mic:REC", "Студийный микрофон и индикатор записи", P(["partner_requests", "partner_projects"])],
  ["P012", "gaining-speed", "Набираем обороты", "Завершить 5 заказов", 150, "partner_orders", m("partner.orders_completed", 5, "cumulative"), "gear:5", "Разгоняющаяся шестерня", P(["partner_requests", "partner_projects"], "заказов")],
  ["P013", "working-mode", "Рабочий режим", "Завершить 10 заказов", 250, "partner_orders", m("partner.orders_completed", 10, "cumulative"), "clock:10", "Студийные часы с нотой на циферблате", P(["partner_requests", "partner_projects"], "заказов")],
  ["P014", "pro-flow", "Профессиональный поток", "Завершить 25 заказов", 400, "partner_orders", m("partner.orders_completed", 25, "cumulative"), "wave:25", "Поток волн через пульт", P(["partner_requests", "partner_projects"], "заказов")],
  ["P015", "in-the-flow", "На потоке", "Завершить 50 заказов", 750, "partner_orders", m("partner.orders_completed", 50, "cumulative"), "wave:50", "Река из звуковых дорожек", P(["partner_requests", "partner_projects"], "заказов")],
  ["P016", "master-of-craft", "Мастер своего дела", "Завершить 100 заказов", 1500, "partner_orders", m("partner.orders_completed", 100, "cumulative"), "laurel:100", "Лавровый венок вокруг фейдера", P(["partner_requests", "partner_projects"], "заказов")],
  ["P017", "studio-legend", "Легенда студии", "Завершить 500 заказов", 5000, "partner_orders", m("partner.orders_completed", 500, "cumulative"), "monument:500", "Студия-монумент", P(["partner_requests", "partner_projects"], "заказов")],
  ["P018", "music-corp", "Музыкальная корпорация", "Завершить 1 000 заказов", 10000, "partner_orders", m("partner.orders_completed", 1000, "cumulative"), "tower:1K", "Небоскрёб-эквалайзер", P(["partner_requests", "partner_projects"], "заказов")],
  ["P019", "together-again", "Снова вместе", "Первый повторный завершённый заказ от клиента", 150, "partner_orders", m("partner.repeat_clients", 1, "single_event"), "hands:↻", "Две руки, замкнутые в круг", P(["partner_requests", "partner_projects"])],
  ["P020", "our-people", "Свои люди", "Повторные завершённые заказы от 20 разных клиентов", 750, "partner_orders", m("partner.repeat_clients", 20, "unique_count"), "hands:20", "Рукопожатие, объединённое со звуковой волной", P(["partner_requests", "partner_projects"], "клиентов")],
  // 3. Рабочие проекты
  ["P021", "desk", "Рабочий стол", "Создать первый проект с подтверждённым участником", 50, "partner_projects", m("partner.projects_joined", 1, "single_event"), "desk", "Студийный стол с двумя креслами", P(["partner_projects"])],
  ["P022", "first-master", "Первый мастер", "Артист впервые утвердил финальный мастер", 100, "partner_projects", m("partner.masters_approved", 1, "single_event"), "vinyl:M", "Мастер-диск с печатью", P(["partner_projects"])],
  ["P023", "done-deal", "Дело сделано", "Завершить первый рабочий проект", 150, "partner_projects", m("partner.projects_completed", 1, "single_event"), "seal", "Восковая печать с нотой", P(["partner_projects"])],
  ["P024", "studio-rhythm", "Студийный ритм", "Завершить 5 проектов", 250, "partner_projects", m("partner.projects_completed", 5, "cumulative"), "metronome:5", "Метроном", P(["partner_projects"], "проектов")],
  ["P025", "sound-lab", "Звуковая лаборатория", "Завершить 10 проектов", 400, "partner_projects", m("partner.projects_completed", 10, "cumulative"), "flask:10", "Колба, в которой кипит звуковая волна", P(["partner_projects"], "проектов")],
  ["P026", "creative-conveyor", "Творческий конвейер", "Завершить 50 проектов", 1000, "partner_projects", m("partner.projects_completed", 50, "cumulative"), "conveyor:50", "Конвейер с пластинками", P(["partner_projects"], "проектов")],
  ["P027", "music-architect", "Архитектор музыки", "Завершить 100 проектов", 2500, "partner_projects", m("partner.projects_completed", 100, "cumulative"), "compass:100", "Чертёж студии и циркуль", P(["partner_projects"], "проектов")],
  ["P028", "on-time", "Точно в срок", "Завершить 10 проектов в согласованный срок", 250, "partner_projects", m("partner.projects_on_time", 10, "cumulative"), "clock:✓", "Часы с галочкой вместо стрелок", P(["partner_projects"], "проектов")],
  ["P029", "flawless", "Безупречный", "Завершить 50 проектов в срок подряд", 1500, "partner_projects", m("partner.on_time_streak", 50, "sequence"), "shield:◆", "Металлический щит с кристаллом и галочкой", P(["partner_projects"], "проектов подряд")],
  ["P030", "sound-empire", "Звуковая империя", "500 утверждённых финальных мастеров в разных проектах", 5000, "partner_projects", m("partner.masters_approved", 500, "unique_count"), "crown:500", "Корона из мастер-дисков", P(["partner_projects"], "мастеров")],
  // 4. Дистрибуция клиентов
  ["P031", "studio-to-world", "Из студии в мир", "Первый релиз клиента выпущен из рабочего проекта", 250, "partner_distribution", m("partner.client_releases", 1, "single_event"), "globe:S", "Пластинка, вылетающая из студии на орбиту", P(["partner_projects", "releases"])],
  ["P032", "release-maker", "Release Maker", "Выпустить 5 релизов клиентов", 300, "partner_distribution", m("partner.client_releases", 5, "cumulative"), "stack:5", "Пять пластинок со штампом студии", P(["partner_projects", "releases"], "релизов")],
  ["P033", "music-guide", "Проводник музыки", "Выпустить 10 релизов клиентов", 500, "partner_distribution", m("partner.client_releases", 10, "cumulative"), "compass:10", "Фонарь-проводник над тропой из нот", P(["partner_projects", "releases"], "релизов")],
  ["P034", "behind-success", "За кулисами успеха", "Выпустить 25 релизов клиентов", 750, "partner_distribution", m("partner.client_releases", 25, "cumulative"), "curtain:25", "Кулисы, раскрывающие сцену", P(["partner_projects", "releases"], "релизов")],
  ["P035", "music-engine", "Музыкальный двигатель", "Выпустить 50 релизов клиентов", 1000, "partner_distribution", m("partner.client_releases", 50, "cumulative"), "gear:50", "Двигатель из шестерён-пластинок", P(["partner_projects", "releases"], "релизов")],
  ["P036", "hit-factory", "Hit Factory", "Выпустить 100 релизов клиентов", 2500, "partner_distribution", m("partner.client_releases", 100, "cumulative"), "factory:100", "Музыкальная фабрика, производящая золотые пластинки", P(["partner_projects", "releases"], "релизов")],
  ["P037", "release-empire", "Release Empire", "Выпустить 500 релизов клиентов", 5000, "partner_distribution", m("partner.client_releases", 500, "cumulative"), "tower:500", "Город из пластинок", P(["partner_projects", "releases"], "релизов")],
  ["P038", "release-king", "Король релизов", "Выпустить 1 000 релизов клиентов", 10000, "partner_distribution", m("partner.client_releases", 1000, "cumulative"), "crown:1K", "Корона на троне из пластинок", P(["partner_projects", "releases"], "релизов")],
  ["P039", "hit-creator", "Создатель хитов", "Один связанный трек клиента набрал 100 000 прослушиваний", 750, "partner_distribution", m("partner.client_track_max", 100000), "console-flame:100K", "Пламя над пультом", P(["partner_projects", "analytics_tracks"], "прослушиваний")],
  ["P040", "gold-producer", "Золотой продюсер", "Связанные релизы клиентов набрали 1 000 000 прослушиваний", 2500, "partner_distribution", m("partner.client_streams", 1000000, "cumulative"), "producer-disc:1M", "Золотая пластинка с продюсерским фейдером", P(["partner_projects", "analytics"], "прослушиваний")],
  // 5. Привлечение артистов
  ["P041", "first-recommendation", "Первая рекомендация", "Привлечь первого подтверждённого артиста", 100, "partner_attraction", m("partner.attracted", 1, "single_event"), "magnet", "Магнит с одной нотой", P(["referrals"])],
  ["P042", "music-guide-5", "Музыкальный проводник", "Привлечь 5 артистов", 150, "partner_attraction", m("partner.attracted", 5, "cumulative"), "magnet:5", "Магнит с пятью нотами", P(["referrals"], "артистов")],
  ["P043", "own-team", "Своя команда", "Привлечь 10 артистов", 250, "partner_attraction", m("partner.attracted", 10, "cumulative"), "people:10", "Команда силуэтов под одним флагом", P(["referrals"], "артистов")],
  ["P044", "ambassador", "Амбассадор", "Привлечь 25 артистов", 500, "partner_attraction", m("partner.attracted", 25, "cumulative"), "megaphone:25", "Мегафон с лентой амбассадора", P(["referrals"], "артистов")],
  ["P045", "gravity-point", "Точка притяжения", "Привлечь 50 артистов", 750, "partner_attraction", m("partner.attracted", 50, "cumulative"), "globe:50", "Планета, к которой летят ноты", P(["referrals"], "артистов")],
  ["P046", "industry-center", "Центр индустрии", "Привлечь 100 артистов", 2500, "partner_attraction", m("partner.attracted", 100, "cumulative"), "tower:100", "Башня-радиовышка", P(["referrals"], "артистов")],
  ["P047", "talent-magnet", "Магнит талантов", "Привлечь 250 артистов", 5000, "partner_attraction", m("partner.attracted", 250, "cumulative"), "magnet:250", "Золотой магнит со звёздами", P(["referrals"], "артистов")],
  ["P048", "icecream-ambassador", "ICECREAM Ambassador", "Привлечь 500 артистов", 10000, "partner_attraction", m("partner.attracted", 500, "cumulative"), "cone:500", "Фирменный рожок в короне", P(["referrals"], "артистов")],
  ["P049", "launch-pad", "Стартовая площадка", "10 привлечённых артистов выпустили первый релиз", 750, "partner_attraction", m("partner.attracted_released", 10, "unique_count"), "rocket:10", "Стартовая площадка с ракетой-нотой", P(["referrals", "releases"], "артистов")],
  ["P050", "new-generation", "Новое поколение", "100 привлечённых артистов выпустили первый релиз", 5000, "partner_attraction", m("partner.attracted_released", 100, "unique_count"), "tree:100", "Росток, из которого растут пластинки", P(["referrals", "releases"], "артистов")],
  // 6. Репутация и наследие
  ["P051", "quick-reply", "Быстрый ответ", "Ответить на 10 заявок быстрее 24 часов с учётом рабочего графика", 150, "partner_reputation", m("partner.fast_replies", 10, "unique_count"), "bolt", "Молния-нота", P(["partner_schedule"], "заявок")],
  ["P052", "always-online", "Всегда на связи", "Обработать 50 заявок в заявленный срок ответа", 500, "partner_reputation", m("partner.sla_replies", 50, "cumulative"), "signal", "Антенна с ровным сигналом", P(["partner_schedule"], "заявок")],
  ["P053", "trending", "Витрина в тренде", "1 000 уникальных просмотров витрины", 250, "partner_reputation", m("partner.showcase_visitors", 1000, "unique_count"), "eye:1K", "Глаз-объектив с бликом", P(["partner_showcases"], "просмотров")],
  ["P054", "popular-place", "Популярное место", "10 000 уникальных просмотров витрины", 750, "partner_reputation", m("partner.showcase_visitors", 10000, "unique_count"), "showroom-lights:10K", "Витрина под прожекторами", P(["partner_showcases"], "просмотров")],
  ["P055", "creative-brand", "Творческий бренд", "100 подтверждённых заявок через собственную витрину", 1000, "partner_reputation", m("partner.requests_confirmed", 100, "cumulative"), "star:100", "Звезда-логотип над витриной", P(["partner_requests"], "заявок")],
  ["P056", "clean-sound-pro", "Чистый звук", "25 подтверждённых положительных оценок выполненной работы", 750, "partner_reputation", m("partner.positive_reviews", 25, "cumulative"), "wave:★", "Чистая волна в звёздной рамке", P(["partner_reviews"], "оценок")],
  ["P057", "year-together", "Год сотрудничества", "1 год партнёрства и минимум один завершённый проект", 500, "partner_reputation", partnerTenure(365, 1), "laurel:1", "Годовое кольцо дерева-пластинки", P(["partner_accounts", "partner_projects"], "дней")],
  ["P058", "time-tested", "Проверено временем", "3 года партнёрства и минимум один завершённый проект", 1500, "partner_reputation", partnerTenure(1095, 1), "hourglass:3", "Песочные часы с золотым песком", P(["partner_accounts", "partner_projects"], "дней")],
  ["P059", "gold-partner", "Золотой партнёр", "5 лет партнёрства и минимум 50 завершённых проектов", 5000, "partner_reputation", partnerTenure(1826, 50), "laurel:5", "Золотой лавр с пятью листьями-годами", P(["partner_accounts", "partner_projects"], "дней")],
  ["P060", "legacy-partner", "ICECREAM Legacy Partner", "Получить 55 других достижений Partner Legacy", 10000, "partner_reputation", collection(55), "crown:BLACK", "Эксклюзивная чёрная эмблема с золотыми контурами", P(["core"], "достижений")],
  ownLabel("PARTNER"),
  // 7. Partner Connect
  ["P062", "connect-channel", "Канал открыт", "Подтвердить первое подключение Telegram или VK", 50, "partner_connect",
    m("connect.verified_channels", 1, "single_event"), "connectPort", "Открытый порт с электрическим импульсом",
    { ...P(["partner_connect"]), unlocked: "Твоё пространство открыто для новых клиентов" }],
  ["P063", "connect-open-doors", "Открытые двери", "Получить первую подтверждённую заявку от внешнего клиента", 100, "partner_connect",
    m("connect.confirmed_requests", 1, "single_event"), "connectDoor", "Свет из открытой двери студии",
    { ...P(["partner_connect"]), unlocked: "Первый клиент нашёл дорогу к твоему музыкальному бизнесу" }],
  ["P064", "connect-multichannel", "Мультиканальный", "Подключить Telegram и VK одновременно и подтвердить оба канала", 250, "partner_connect",
    m("connect.active_channels", 2, "unique_count"), "connectNodes", "Два узла, соединённые звуковой волной",
    { ...P(["partner_connect"], "каналов"), unlocked: "Твои клиенты могут связаться с тобой там, где им удобно" }],
  ["P065", "connect-without-borders", "Без границ", "Завершить первый подтверждённый заказ клиента без регистрации в ICECREAMMUSIC", 150, "partner_connect",
    m("connect.guest_orders", 1, "single_event"), "connectHandshake", "Рукопожатие между двумя пространствами",
    { ...P(["partner_connect"]), unlocked: "Настоящее сотрудничество не знает границ" }],
  ["P066", "connect-digital-studio", "Цифровая студия", "Завершить 25 подтверждённых заказов внешних клиентов", 500, "partner_connect",
    m("connect.completed_orders", 25, "cumulative"), "connectStudio", "Миниатюрная студия в кристалле",
    { ...P(["partner_connect"], "заказов"), unlocked: "Твой музыкальный бизнес уверенно развивается в цифровом пространстве" }],
  ["P067", "connect-music-bridge", "Музыкальный мост", "Помочь 10 разным внешним клиентам выпустить музыку через ICECREAMMUSIC", 1500, "partner_connect",
    m("connect.released_clients", 10, "unique_count"), "connectBridge", "Золотой мост между микрофоном и виниловой пластинкой",
    { ...P(["partner_connect", "releases"], "клиентов"), unlocked: "Ты помог музыке найти дорогу от студии к слушателям" }]
];

function build(rows: Row[], owner: OwnerType): AchievementDefinition[] {
  return rows.map(([id, slug, title, description, xp, category, condition, icon, art, options = {}], index) => {
    const rarity = rarityForXp(xp);
    return {
      id,
      slug,
      owner,
      category,
      title,
      ...(options.titleEn ? { titleEn: options.titleEn } : {}),
      description,
      unlockedDescription: options.unlocked ?? `${description} — выполнено.`,
      rarity,
      xp,
      icon,
      art,
      condition,
      unit: options.unit ?? "",
      secret: options.secret ?? false,
      private: options.private ?? false,
      modules: options.modules ?? ["core"],
      ruleVersion: 1,
      order: index + 1,
      notifyPriority: RARITY_STYLES[rarity].notifyPriority,
      createdAt: category === "partner_connect" ? "2026-12-17" : CREATED_AT,
      ...(options.secretHint ? { secretHint: options.secretHint } : {})
    } satisfies AchievementDefinition;
  });
}

export const ARTIST_ACHIEVEMENTS: readonly AchievementDefinition[] = build(ARTIST_ROWS, "ARTIST");
export const PARTNER_ACHIEVEMENTS: readonly AchievementDefinition[] = build(PARTNER_ROWS, "PARTNER");
export const ACHIEVEMENTS: readonly AchievementDefinition[] = [...ARTIST_ACHIEVEMENTS, ...PARTNER_ACHIEVEMENTS];

const BY_ID = new Map(ACHIEVEMENTS.map((item) => [item.id, item]));
export function getAchievement(id: string): AchievementDefinition | undefined {
  return BY_ID.get(id);
}

export function achievementsFor(owner: OwnerType): readonly AchievementDefinition[] {
  return owner === "ARTIST" ? ARTIST_ACHIEVEMENTS : PARTNER_ACHIEVEMENTS;
}

/** The partner achievements the brief recommends for a public showcase. */
export const RECOMMENDED_PUBLIC_PARTNER = ["P011", "P015", "P016", "P020", "P029", "P036", "P040", "P059", "P060"];

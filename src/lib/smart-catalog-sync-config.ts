export type SmartCanonicalColumn =
  | "title"
  | "artist"
  | "label"
  | "upc"
  | "isrc"
  | "release_date"
  | "end_date"
  | "track_number"
  | "platform"
  | "usage_period"
  | "rights_type"
  | "territory"
  | "content_type"
  | "usage_type"
  | "quantity"
  | "streams"
  | "paid_streams"
  | "gross_amount"
  | "royalty_author"
  | "royalty_related"
  | "royalty_total"
  | "album_title"
  | "lyrics_author"
  | "music_author"
  | "author_rights_share"
  | "related_rights_share"
  | "licensee_code"
  | "internal_code"
  | "genre"
  | "language"
  | "explicit"
  | "composer"
  | "publisher"
  | "artwork_url"
  | "duration";

export const SMART_COLUMN_SYNONYMS: Record<SmartCanonicalColumn, string[]> = {
  title: [
    "Track Title",
    "Song",
    "Song Name",
    "Title",
    "Название",
    "Трек",
    "Название трека",
    "Композиция",
    "Наименование", "Наименование объекта", "Track", "Track Name", "Release Title"
  ],
  artist: ["Artist", "Primary Artist", "Main Artist", "Исполнитель", "Артист", "Performer", "Artist Name", "Artists", "Artist(s)", "Исполнители", "Артисты"],
  label: ["Label", "Лейбл", "Правообладатель", "Импринт", "Imprint", "Label Name", "Sublabel", "Record Label"],
  upc: ["UPC", "EAN", "Product UPC", "Barcode", "Штрихкод", "UPC Code", "Код UPC", "Release UPC"],
  isrc: ["ISRC", "Track ISRC", "Код трека", "ISRC Code"],
  release_date: [
    "Release Date",
    "Launch Date",
    "Date",
    "Дата релиза",
    "Начало реализации",
    "Период начала", "Start Date", "Period Start", "Sales Start", "Reporting Start", "Начало периода", "Дата начала"
  ],
  end_date: ["End Date", "Окончание реализации", "Period End", "Период окончания", "Sales End", "Reporting End", "Конец периода", "Дата окончания"],
  track_number: ["Track Number", "No.", "№", "Номер трека", "Track No"],
  platform: ["Platform", "Store", "DSP", "Платформа", "Площадка", "Магазин", "Service", "Retailer", "Channel", "Partner", "Digital Service Provider", "Сервис"],
  usage_period: ["Usage Period", "Период использования", "Период реализации", "Sales Period", "Sales Month", "Reporting Period", "Reporting Month", "Месяц продажи", "Period", "Период"],
  rights_type: ["Rights Type", "Тип прав"],
  territory: ["Territory", "Country", "Страна", "Территория", "Territories", "Country of Sale", "Region", "Регион"],
  content_type: ["Content Type", "Тип контента"],
  usage_type: ["Usage Type", "Вид использования", "Тип использования", "Type", "Sale Type", "Sales Type", "Transaction Type", "Type of Use", "Use Type"],
  quantity: ["Quantity", "Count", "Streams", "Количество", "Кол-во", "Прослушивания", "Units", "Plays", "Qty", "Number of Streams", "Тираж", "Кол-во/Тираж"],
  streams: ["All Streams", "Все прослушивания"],
  paid_streams: ["Pay Streams", "Paid Streams", "Прослушивания >30 секунд", "Платные прослушивания"],
  gross_amount: ["Gross Amount", "Собранная сумма", "Сумма до комиссии", "Revenue", "Доход", "Gross Revenue", "Collected Amount", "Amount Collected"],
  royalty_author: [
    "Вознаграждение Лицензиара (Авторские)",
    "Вознаграждение ЛИЦЕНЗИАРА за авторские права",
    "Author Royalty",
    "Publishing Royalty",
    "Авторские", "Вал авторский", "Licensor Remuneration (Copyright)", "Licensor Fee (Copyright)", "Copyright Royalty", "Author's Royalty", "Authors Royalty"
  ],
  royalty_related: [
    "Вознаграждение Лицензиара (Смежные)",
    "Вознаграждение ЛИЦЕНЗИАРА за смежные права",
    "Related Rights Royalty",
    "Neighboring Royalty",
    "Смежные", "Вал смежный", "Licensor Remuneration (Related Rights)", "Licensor Remuneration (Related)", "Licensor Fee (Related)", "Related Royalty", "Neighbouring Rights Royalty"
  ],
  royalty_total: [
    "Вознаграждение Лицензиара (Всего)",
    "Итого вознаграждение ЛИЦЕНЗИАРА",
    "Total Royalty",
    "Net Royalty",
    "К выплате",
    "К начислению",
    "Всего", "Вал общий", "Licensor Remuneration (Total)", "Licensor Fee (Total)", "Net Revenue", "Net Amount", "Earnings", "Total Earnings", "Payable Amount", "Итого вознаграждение"
  ],
  album_title: ["Album", "Album Title", "Название альбома", "Альбом"],
  lyrics_author: ["Lyrics Author", "Автор слов", "Автор текста"],
  music_author: ["Music Author", "Автор музыки"],
  author_rights_share: ["Author Rights Share", "Доля авторских прав Лицензиара", "Доля авторских прав"],
  related_rights_share: ["Related Rights Share", "Доля смежных прав Лицензиара", "Доля смежных прав"],
  licensee_code: ["Licensee Code", "Код лицензиара", "RCID"],
  internal_code: ["Код", "Code", "Internal Code", "Catalog Code", "ПО КОД", "ПО КОД/ISRC", "Код продукта", "Product Code"],
  genre: ["Genre", "Жанр"],
  language: ["Language", "Язык"],
  explicit: ["Explicit", "18+", "Нецензурный"],
  composer: ["Composer", "Композитор"],
  publisher: ["Publisher", "Издатель"],
  artwork_url: ["Artwork URL", "Cover URL", "Обложка", "Обложка URL"],
  duration: ["Duration", "Длительность", "Length"]
};

export const SMART_COLUMN_PRIORITY: SmartCanonicalColumn[] = [
  "isrc",
  "upc",
  "track_number",
  "title",
  "artist",
  "label",
  "release_date",
  "end_date",
  "platform",
  "usage_period",
  "rights_type",
  "territory",
  "content_type",
  "usage_type",
  "quantity",
  "streams",
  "paid_streams",
  "gross_amount",
  "royalty_author",
  "royalty_related",
  "royalty_total",
  "album_title",
  "lyrics_author",
  "music_author",
  "author_rights_share",
  "related_rights_share",
  "licensee_code",
  "internal_code",
  "genre",
  "language",
  "explicit",
  "composer",
  "publisher",
  "artwork_url",
  "duration"
];

export const SMART_SUPPORTED_ENCODINGS = ["utf-8", "utf-8-bom", "windows-1251"] as const;

export const SMART_SUPPORTED_DELIMITERS = [",", ";", "\t", "|"] as const;

export const SMART_DEFAULT_PLATFORM_COMMISSION_RATE = 0.1;

export const SMART_CATALOG_UPDATABLE_FIELDS = [
  "isrc",
  "upc",
  "release_date",
  "genre",
  "language",
  "explicit",
  "composer",
  "publisher",
  "artwork_url",
  "duration",
  "track_number",
  "artist",
  "title",
  "label"
] as const;

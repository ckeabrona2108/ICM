/**
 * Languages of a release and a track: the full list our distributor accepts (65, checked 2026-12-25).
 * `value` is what a release keeps. The first ones were saved in their own names before, so they stay as they are.
 */
export interface ReleaseLanguage {
  value: string;
  label: string;
  /** ISO 639-1 code, for the synced lyrics file. */
  iso: string;
  group: "Частые" | "Языки России и соседних стран" | "Остальные языки";
}

const COMMON = "ru:Русский:Русский|en:English:Английский|uk:Українська:Украинский|kk:Қазақша:Казахский|be:Беларуская:Белорусский|tr:Türkçe:Турецкий|es:Español:Испанский|de:Deutsch:Немецкий|fr:Français:Французский|it:Italiano:Итальянский";
const NEAR = "az:Азербайджанский|hy:Армянский|ka:Грузинский|ky:Киргизский|lv:Латышский|lt:Литовский|ro:Румынский|tg:Таджикский|tt:Татарский|tk:Туркменский|uz:Узбекский|ce:Чеченский|cv:Чувашский|et:Эстонский";
const OTHER =
  "ae:Авестийский|ar:العربية:Арабский|af:Африкаанс|bn:Бенгальский|bg:Болгарский|hu:Венгерский|vi:Вьетнамский|ht:Гаитянский|el:Греческий|da:Датский|zu:Зулу|he:Иврит|id:Индонезийский|ga:Ирландский|is:Исландский|ca:Каталанский|zh:中文:Китайский|ko:한국어:Корейский|lo:Лаосский|la:Латинский|ms:Малайский|nl:Нидерландский|no:Норвежский|pa:Пенджабский|fa:Персидский|pl:Польский|pt:Português:Португальский|sa:Санскрит|sk:Словацкий|sl:Словенский|tl:Тагальский|th:Тайский|ta:Тамильский|te:Телугу|ur:Урду|fi:Финский|hi:Hindi:Хинди|hr:Хорватский|cs:Чешский|sv:Шведский|ja:日本語:Японский";

const read = (list: string, group: ReleaseLanguage["group"]): ReleaseLanguage[] =>
  list.split("|").map((item) => {
    const [iso, value, label = value] = item.split(":");
    return { iso, value, label, group };
  });

export const RELEASE_LANGUAGES: ReleaseLanguage[] = [
  ...read(COMMON, "Частые"),
  ...read(NEAR, "Языки России и соседних стран"),
  ...read(OTHER, "Остальные языки")
];

export const INSTRUMENTAL_LANGUAGE = "Инструментал";
/** For a drop-down. «Инструментал» stays because releases already keep it. */
export const RELEASE_LANGUAGE_OPTIONS = [
  ...RELEASE_LANGUAGES.map(({ value, label, group }) => ({ value, label, group: group as string })),
  { value: INSTRUMENTAL_LANGUAGE, label: INSTRUMENTAL_LANGUAGE, group: "Без вокала" }
];

const BY_VALUE = new Map(RELEASE_LANGUAGES.map((item) => [item.value, item]));

/** «English» → «Английский»; anything unknown stays as written. */
export function languageLabel(value: string | null | undefined): string {
  return BY_VALUE.get(value?.trim() ?? "")?.label ?? value?.trim() ?? "";
}

export function languageIso(value: string): string | null {
  return BY_VALUE.get(value)?.iso ?? null;
}

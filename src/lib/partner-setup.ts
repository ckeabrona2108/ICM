import { surveySchema } from "@/lib/partner-experience";
import { z } from "zod";

import { ONBOARDING_ARTIST_OPTIONS, ONBOARDING_RELEASE_OPTIONS } from "@/lib/partner-onboarding";
import { partnerDetailsSchema, SPECIALTIES, type Profile, type Service } from "@/lib/partner-showcase-schema";

/**
 * The first-visit setup of a partner: a short questionnaire whose answers become the showcase
 * profile and a ready list of services with prices, sent for review in one go.
 */

type Specialty = (typeof SPECIALTIES)[number];
type PriceType = Service["priceType"];

export interface SetupServiceTemplate {
  id: string;
  title: string;
  category: string;
  summary: string;
  priceType: PriceType;
  amount: number | null;
  turnaround: string;
  revisions?: number;
  currency?: Service["currency"];
  included?: string;
  requirements?: string;
}

/** What each kind of partner usually sells, with a typical starting price the partner can change. */
export const SETUP_SERVICE_TEMPLATES: Record<Specialty, SetupServiceTemplate[]> = {
  "Студия звукозаписи": [
    { id: "vocal-recording", title: "Запись вокала", category: "Запись", summary: "Запись в студии со звукорежиссёром", priceType: "hourly", amount: 1500, turnaround: "В день записи" },
    { id: "studio-rent", title: "Аренда студии", category: "Запись", summary: "Студия и оборудование на время сессии", priceType: "hourly", amount: 1200, turnaround: "По записи" }
  ],
  "Звукорежиссёр": [
    { id: "session-engineering", title: "Сопровождение записи", category: "Запись", summary: "Ведение сессии и подготовка дорожек", priceType: "hourly", amount: 1500, turnaround: "В день записи" }
  ],
  "Инженер сведения и мастеринга": [
    { id: "mixing", title: "Сведение трека", category: "Сведение", summary: "Вокал и бит в одном звучании", priceType: "fixed", amount: 4500, turnaround: "3 дня", revisions: 2 },
    { id: "mastering", title: "Мастеринг трека", category: "Мастеринг", summary: "Громкость и звучание под стриминги", priceType: "from", amount: 2500, turnaround: "2 дня", revisions: 1 }
  ],
  "Битмейкер": [
    { id: "beat-lease", title: "Бит в аренду", category: "Биты", summary: "Готовый бит с правом на релиз", priceType: "from", amount: 3000, turnaround: "1 день" },
    { id: "beat-exclusive", title: "Эксклюзивный бит", category: "Биты", summary: "Бит под ваш трек, только для вас", priceType: "from", amount: 15000, turnaround: "5 дней", revisions: 2 }
  ],
  "Музыкальный продюсер": [
    { id: "track-production", title: "Продюсирование трека", category: "Продюсирование", summary: "От идеи и демо до готового трека", priceType: "quote", amount: null, turnaround: "По договорённости" }
  ],
  "Музыкальный лейбл": [
    { id: "release-distribution", title: "Выпуск релиза", category: "Дистрибуция", summary: "Подготовка релиза к отправке на площадки", priceType: "quote", amount: null, turnaround: "От 2 рабочих дней" }
  ],
  "Аранжировщик": [
    { id: "arrangement", title: "Аранжировка", category: "Аранжировка", summary: "Полная аранжировка под ваш вокал", priceType: "from", amount: 8000, turnaround: "5 дней", revisions: 2 }
  ],
  "Дизайнер обложек": [
    { id: "cover-art", title: "Обложка для релиза", category: "Дизайн", summary: "Обложка 3000×3000 под требования площадок", priceType: "fixed", amount: 3000, turnaround: "3 дня", revisions: 2 }
  ],
  "Видеограф": [
    { id: "music-video", title: "Съёмка клипа", category: "Видео", summary: "Съёмка и монтаж клипа", priceType: "from", amount: 30000, turnaround: "По договорённости" },
    { id: "short-videos", title: "Вертикальные видео", category: "Видео", summary: "Короткие ролики для соцсетей", priceType: "from", amount: 5000, turnaround: "3 дня" }
  ],
  "Специалист по музыкальному продвижению": [
    { id: "release-promo", title: "Продвижение релиза", category: "Продвижение", summary: "План и запуск продвижения трека", priceType: "from", amount: 10000, turnaround: "2–4 недели" }
  ],
  "Музыкальная школа": [
    { id: "vocal-lesson", title: "Урок вокала", category: "Обучение", summary: "Индивидуальное занятие с педагогом", priceType: "hourly", amount: 2000, turnaround: "По расписанию" }
  ],
  "Дистрибьютор": [{ id: "release-distribution", title: "Выпуск релиза", category: "Дистрибуция", summary: "Подготовка релиза к отправке на площадки", priceType: "quote", amount: null, turnaround: "" }],
  "Другой специалист": []
};

export const SETUP_GENRES = ["Рэп", "Поп", "R&B", "Рок", "Электроника", "Инди", "Альтернатива", "Фонк", "Джаз", "Другое"] as const;
export const SETUP_EXPERIENCE = ["Меньше года", "1–3 года", "3–5 лет", "5–10 лет", "Больше 10 лет"] as const;

/** The services that fit the chosen specialties, without repeats, in the order the specialties were chosen. */
export function templatesFor(specialties: readonly string[]): SetupServiceTemplate[] {
  const seen = new Set<string>();
  return specialties.flatMap((specialty) => SETUP_SERVICE_TEMPLATES[specialty as Specialty] ?? [])
    .filter((template) => !seen.has(template.id) && Boolean(seen.add(template.id)));
}

const priced = (type: PriceType) => type === "fixed" || type === "from" || type === "hourly";

const setupServiceSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9-]{3,50}$/u),
  title: z.string().trim().min(2, "Укажите название услуги.").max(120),
  category: z.string().trim().max(100).default(""),
  summary: z.string().trim().max(240).default(""),
  priceType: z.enum(["fixed", "from", "hourly", "quote", "free"]),
  amount: z.number().positive().max(100_000_000).nullable(),
  turnaround: z.string().trim().max(120).default(""),
  currency: z.enum(["RUB","USD","EUR"]).optional(),
  included: z.string().max(2000).optional(),
  requirements: z.string().max(2000).optional(),
  revisions: z.number().int().min(0).max(500).nullable().default(null)
}).transform((service) => ({
  ...service,
  amount: priced(service.priceType) ? service.amount : null,
  priceType: priced(service.priceType) && service.amount === null ? "quote" as const : service.priceType
}));

export const setupSchema = z.object({
  country: z.string().trim().max(80).optional(),
  languages: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  socialLinks: z.array(z.string().trim().max(500)).max(10).optional(),
  replacePublicFields: z.boolean().optional(),
  details: partnerDetailsSchema.optional(),
  submitForReview: z.boolean().default(true),
  survey: surveySchema.optional(),
  brandName: z.string().trim().min(2, "Введите название.").max(80),
  /** A new address the partner asks for; empty keeps the one they have. */
  requestedAddress: z.string().trim().toLowerCase().max(30).optional(),
  city: z.string().trim().max(80).default(""),
  workMode: z.enum(["online", "offline", "hybrid"]),
  specialties: z.array(z.enum(SPECIALTIES)).min(1, "Выберите, чем вы занимаетесь.").max(SPECIALTIES.length),
  artistsPerMonth: z.enum(ONBOARDING_ARTIST_OPTIONS).nullable().default(null),
  releasesPerMonth: z.enum(ONBOARDING_RELEASE_OPTIONS).nullable().default(null),
  experience: z.enum(SETUP_EXPERIENCE).nullable().default(null),
  genres: z.array(z.enum(SETUP_GENRES)).max(SETUP_GENRES.length).default([]),
  services: z.array(setupServiceSchema).max(20).default([]),
  logoUrl: z.string().trim().max(500).default(""),
  coverUrl: z.string().trim().max(500).default(""),
  summary: z.string().trim().min(3, "Напишите пару слов о себе.").max(200),
  bio: z.string().trim().max(4000).default(""),
  telegram: z.string().trim().max(64).default(""),
  email: z.string().trim().max(200).default(""),
  phone: z.string().trim().max(32).default(""),
  vk: z.string().trim().max(100).default("")
});

export type SetupAnswers = z.infer<typeof setupSchema>;

/** "@name", "t.me/name" or a full link, as the https link the showcase accepts. */
export function telegramLink(value: string): string {
  const text = value.trim();
  if (!text) return "";
  const name = /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{3,32})\/?$/u.exec(text)?.[1]
    ?? /^@?([A-Za-z0-9_]{3,32})$/u.exec(text)?.[1];
  return name ? `https://t.me/${name}` : "";
}

/** "vk.com/name", "@name" or a full link, as the https link the showcase accepts. */
export function vkLink(value: string): string {
  const text = value.trim();
  if (!text) return "";
  const name = /^(?:https?:\/\/)?(?:m\.)?vk\.(?:com|ru)\/([A-Za-z0-9_.]{2,64})\/?$/u.exec(text)?.[1]
    ?? /^@?([A-Za-z][A-Za-z0-9_.]{1,63})$/u.exec(text)?.[1];
  return name ? `https://vk.com/${name}` : "";
}

/** A one-line description for the showcase header, built from what the partner does. */
export function suggestSummary(specialties: readonly string[], city: string): string {
  const works = templatesFor(specialties).map((template) => template.category.toLowerCase());
  const unique = [...new Set(works)].slice(0, 3);
  const head = unique.length
    ? unique.join(", ").replace(/, ([^,]*)$/u, " и $1")
    : "музыкальные услуги";
  const line = `${head.charAt(0).toUpperCase()}${head.slice(1)} для артистов`;
  return city ? `${line} · ${city}` : line;
}

/** A first "about us" text from the answers; the partner edits it before saving. */
export function suggestBio(answers: {
  brandName: string;
  specialties: readonly string[];
  genres: readonly string[];
  artistsPerMonth: string | null;
  experience: string | null;
  workMode: SetupAnswers["workMode"];
  city: string;
}): string {
  const mode = answers.workMode === "online" ? "Работаем онлайн" : answers.workMode === "offline"
    ? `Работаем в студии${answers.city ? ` (${answers.city})` : ""}`
    : `Работаем онлайн и в студии${answers.city ? ` (${answers.city})` : ""}`;
  const topics = [...new Set(templatesFor(answers.specialties).map(({ category }) => category.toLowerCase()))];
  const focus = topics.length ? `Направления работы — ${new Intl.ListFormat("ru").format(topics)}.` : "";
  return [
    `${answers.brandName}. ${mode}.`,
    focus,
    answers.genres.length ? `Жанры: ${answers.genres.join(", ")}.` : null,
    answers.experience ? `Опыт работы — ${answers.experience.toLowerCase()}.` : null
  ].filter(Boolean).join(" ");
}

/** The showcase profile from the answers, keeping the address and anything the draft already had. */
export function buildSetupProfile(answers: SetupAnswers, params: { slug: string; prior: Profile | null; accountEmail: string | null }): Profile {
  const contacts = [
    telegramLink(answers.telegram),
    vkLink(answers.vk ?? ""),
    answers.email || params.accountEmail || "",
    answers.phone
  ].filter((value, index, list) => value && list.indexOf(value) === index);
  return {
    accent: answers.details?.accent ?? params.prior?.accent,
    schedule: answers.details?.schedule ?? params.prior?.schedule,
    licenses: params.prior?.licenses,
    licensor: params.prior?.licensor,
    beatRulesAcceptedAt: params.prior?.beatRulesAcceptedAt,
    team: params.prior?.team,
    studioDetails: answers.details?.studio ? { ...params.prior?.studioDetails, ...answers.details.studio } : params.prior?.studioDetails,
    slug: params.prior?.slug ?? params.slug,
    brandName: answers.brandName,
    logoUrl: answers.replacePublicFields ? answers.logoUrl : answers.logoUrl || params.prior?.logoUrl || "",
    coverUrl: answers.replacePublicFields ? answers.coverUrl : answers.coverUrl || params.prior?.coverUrl || "",
    requestedAddress: answers.requestedAddress ?? params.prior?.requestedAddress ?? "",
    backgroundUrl: params.prior?.backgroundUrl ?? "",
    summary: answers.summary,
    bio: answers.bio,
    specialties: answers.specialties,
    genres: answers.genres,
    experience: answers.experience ?? params.prior?.experience ?? "",
    country: answers.country ?? params.prior?.country ?? "Россия",
    city: answers.city,
    workMode: answers.workMode,
    languages: answers.languages ?? params.prior?.languages ?? ["Русский"],
    socialLinks: answers.socialLinks ?? params.prior?.socialLinks ?? [],
    contacts: answers.replacePublicFields || contacts.length ? contacts : params.prior?.contacts ?? [],
    photos: params.prior?.photos.length ? params.prior.photos : answers.coverUrl ? [answers.coverUrl] : []
  };
}

/** One chosen service as the showcase stores it: visible, in the order of the list. */
export function buildSetupService(service: SetupAnswers["services"][number], position: number, workMode: SetupAnswers["workMode"]): Service {
  return {
    slug: service.id,
    title: service.title,
    category: service.category,
    summary: service.summary,
    description: "",
    imageUrl: "",
    amount: service.amount,
    currency: service.currency ?? "RUB",
    priceType: service.priceType,
    turnaround: service.turnaround,
    revisions: service.revisions,
    workMode,
    included: service.included ?? "",
    requirements: service.requirements ?? "",
    options: "",
    visible: true,
    position,
    studio: false
  };
}

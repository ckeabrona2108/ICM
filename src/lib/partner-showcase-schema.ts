import { scheduleSchema } from "./partner-week";
import { z } from "zod";

import { parseShowcasePhotoPath } from "./partner-showcase-photo";

export const SPECIALTIES = [
  "Студия звукозаписи", "Звукорежиссёр", "Инженер сведения и мастеринга", "Битмейкер",
  "Музыкальный продюсер", "Музыкальный лейбл", "Аранжировщик", "Дизайнер обложек",
  "Видеограф", "Специалист по музыкальному продвижению", "Музыкальная школа", "Дистрибьютор", "Другой специалист"
] as const;

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).default("");
const requiredText = (max: number) => text(max).min(1, "Заполните обязательное поле.");
const slug = z.string().trim().toLowerCase().regex(
  /^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/u,
  "Укажите адрес из 3–50 латинских букв, цифр или дефисов."
);
export const showcaseSlug = slug.refine((value) => value !== "preview", "Этот адрес зарезервирован.");
const https = text(500).refine((value) => {
  if (!/^https:\/\//iu.test(value) || /[\s\\]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}, "Укажите ссылку HTTPS.");
const photoUrl = z.union([https, text(500).refine((value) => parseShowcasePhotoPath(value) !== null, "Укажите фотографию или HTTPS-ссылку.")]);
const optionalPhotoUrl = z.union([z.literal(""), photoUrl]).default("");
const contact = text(500).refine((value) =>
  https.safeParse(value).success ||
  z.string().email().safeParse(value).success ||
  /^\+?[0-9][0-9 ()-]{5,23}[0-9]$/u.test(value),
"Укажите телефон, email или HTTPS-ссылку.");
const workMode = z.enum(["online", "offline", "hybrid"]).default("online");

export const studioDetailsSchema = z.object({
  title: text(80), description: text(1500), address: text(160),
  city: text(80), country: text(80), rooms: z.number().int().min(1).max(1000),
  equipment: text(1000), instruments: text(500), features: text(500),
  format: text(120), phone: text(40), services: text(800),
  photos: z.array(photoUrl).max(8), pricePerHour: z.number().int().min(0).max(1_000_000)
}).partial();

export const SHOWCASE_ACCENTS = ["#7b61ff", "#245edb", "#08795f", "#b44134", "#ac3679"] as const;
const accent = z.enum(SHOWCASE_ACCENTS).optional();

/** A beat licence the partner sells: shown when a client presses «Купить» or «Арендовать» on a beat. */
export const BEAT_DELIVERY_KINDS = ["mp3", "wav", "trackout"] as const;
export type BeatDeliveryKind = (typeof BEAT_DELIVERY_KINDS)[number];

/** What the buyer may do with the song, as the table of a beat licence agreement lists it. */
export const licenseTermsSchema = z.object({
  /** Songs (master recordings) the buyer may make on the beat. */
  songs: z.number().int().min(1).max(1000).default(1),
  /** Sold and free copies, streams included; 0 means no limit. */
  copies: z.number().int().min(0).max(1_000_000_000).default(0),
  /** Years the licence lasts; 0 means for the whole term of the copyright. */
  years: z.number().int().min(0).max(99).default(0),
  /** The buyer must name the beatmaker in the release. */
  credit: z.boolean().default(false),
  /** Music videos, TV shows, adverts, films and games. */
  sync: z.boolean().default(true),
  /** Concerts and radio. */
  performance: z.boolean().default(true)
});
export type LicenseTerms = z.infer<typeof licenseTermsSchema>;

export const licenseSchema = z.object({
  title: requiredText(60),
  note: optionalText(160),
  amount: z.number().int().min(0).max(10_000_000),
  /** Offered by «Арендовать»; the others by «Купить». */
  rent: z.boolean().default(false),
  /** Files the buyer downloads after the partner confirms payment. */
  files: z.array(z.enum(BEAT_DELIVERY_KINDS)).max(3).optional(),
  /** Full rights: the beat leaves sale once this licence is delivered. */
  exclusive: z.boolean().optional(),
  terms: licenseTermsSchema.optional()
});
/** A person who works at the studio or label; works with the same `member` name appear under them. */
export const teamMemberSchema = z.object({
  name: requiredText(80),
  role: optionalText(80),
  experience: optionalText(60),
  photoUrl: optionalPhotoUrl
});
export type License = z.infer<typeof licenseSchema>;
export type TeamMember = z.infer<typeof teamMemberSchema>;

export const profileSchema = z.object({
  accent,
  licenses: z.array(licenseSchema).max(6).optional(),
  /** Who grants beat licences: the full name or the company, as it appears in the licence PDF. */
  licensor: text(160).optional(),
  /** When the partner accepted the beat sale rules (BEAT_SALE_RULES); set by the server, not the browser. */
  beatRulesAcceptedAt: z.string().max(40).optional(),
  team: z.array(teamMemberSchema).max(12).optional(),
  schedule: scheduleSchema.optional(),
  studioDetails: studioDetailsSchema.optional(),
  slug: showcaseSlug,
  brandName: requiredText(100),
  logoUrl: optionalPhotoUrl,
  coverUrl: optionalPhotoUrl,
  /** A picture behind the whole showcase page, darkened so the text stays readable. */
  backgroundUrl: optionalPhotoUrl,
  /**
   * The address the partner asks for (name.icecreammusic.net). It goes to review with the showcase
   * and replaces the account's address only when a moderator approves it; empty keeps the current one.
   */
  requestedAddress: z.string().trim().toLowerCase().max(30).optional(),
  summary: requiredText(200),
  bio: optionalText(4000),
  specialties: z.array(z.enum(SPECIALTIES)).min(1).max(SPECIALTIES.length),
  genres: z.array(requiredText(40)).max(12).default([]),
  experience: optionalText(220),
  country: optionalText(80),
  city: optionalText(80),
  workMode,
  languages: z.array(requiredText(40)).max(12).default([]),
  socialLinks: z.array(https).max(10).default([]),
  contacts: z.array(contact).max(10).default([]),
  photos: z.array(photoUrl).max(12).default([])
});

export const serviceSchema = z.object({
  slug,
  title: requiredText(120),
  category: optionalText(100),
  summary: optionalText(240),
  description: optionalText(4000),
  imageUrl: optionalPhotoUrl,
  amount: z.number().positive().max(100_000_000)
    .refine((value) => Number(value.toFixed(2)) === value, "Укажите цену с точностью до двух знаков.")
    .nullable().default(null),
  currency: z.enum(["RUB", "EUR", "USD"]).default("RUB"),
  priceType: z.enum(["fixed", "from", "hourly", "quote", "free"]),
  turnaround: optionalText(120),
  revisions: z.number().int().min(0).max(500).nullable().default(null),
  workMode,
  included: optionalText(2000),
  requirements: optionalText(2000),
  options: optionalText(2000),
  visible: z.boolean().default(false),
  position: z.number().int().min(0).max(10000).default(0),
  studio: z.boolean().default(false)
}).superRefine((service, ctx) => {
  const hasPrice = ["fixed", "from", "hourly"].includes(service.priceType);
  if (hasPrice !== (service.amount !== null)) {
    ctx.addIssue({ code: "custom", path: ["amount"], message: hasPrice ? "Укажите стоимость." : "Очистите поле стоимости." });
  }
});

const portfolioFields = z.object({
  title: requiredText(120),
  client: optionalText(120),
  bpm: z.number().int().min(1).max(999).optional(),
  musicalKey: text(24).optional(),
  serviceSlug: slug.optional(),
  coverUrl: optionalPhotoUrl,
  description: optionalText(2000),
  role: optionalText(200),
  /** May stay empty for a beat on sale with a preview file uploaded to us. */
  url: z.union([z.literal(""), photoUrl]),
  genre: optionalText(60),
  year: z.number().int().min(1900).max(new Date().getFullYear() + 1).nullable().default(null),
  kind: z.enum(["audio", "release", "image", "video", "platform", "icm"]),
  featured: z.boolean().default(false),
  /** A beat on sale: the showcase shows «Арендовать» and «Купить» with the partner's licences. */
  forSale: z.boolean().optional(),
  /** The «до» version of a mix, so clients can compare it with the result in `url`. */
  beforeUrl: z.union([z.literal(""), https]).optional(),
  /** The team member who did this work. */
  member: text(80).optional(),
  /** A beat's author as the licence names them: full name, self-employed or sole trader. */
  author: text(160).optional(),
  /** When a beat was added in «Мои биты»: newest first on the showcase. */
  addedAt: z.string().max(40).optional(),
  rightsConfirmed: z.boolean()
});
export const portfolioSchema = portfolioFields.superRefine((item, ctx) => {
  if (!item.url && !item.forSale) ctx.addIssue({ code: "custom", path: ["url"], message: "Укажите ссылку на работу." });
  if (item.kind !== "image" && parseShowcasePhotoPath(item.url)) {
    ctx.addIssue({ code: "custom", path: ["url"], message: "Укажите HTTPS-ссылку на работу." });
  }
});

export const partnerDetailsSchema = z.object({
  accent,
  studio: studioDetailsSchema.optional(),
  schedule: scheduleSchema.optional(),
  portfolio: z.array(portfolioSchema).max(60).superRefine((works, ctx) => {
    if (works.filter((item) => item.featured).length > 10) ctx.addIssue({ code: "custom", message: "Можно выбрать до 10 избранных работ." });
    if (works.some((item) => !item.rightsConfirmed)) ctx.addIssue({ code: "custom", message: "Подтвердите право на публикацию работ." });
    const links = works.map((item) => item.url).filter(Boolean);
    if (new Set(links).size !== links.length) ctx.addIssue({ code: "custom", message: "Укажите разные ссылки на работы." });
  }).optional()
});
export const partnerDetailsDraftSchema = partnerDetailsSchema.extend({
  portfolio: z.array(portfolioFields.extend({
    title: text(120), url: text(500), year: z.number().nullable().default(null), bpm: z.number().optional()
  })).max(60).optional()
});
export type PartnerDetails = z.infer<typeof partnerDetailsSchema>;

export const showcaseMutationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("saveProfile"), profile: profileSchema }),
  z.object({ action: z.literal("saveService"), id: z.string().uuid().optional(), service: serviceSchema }),
  z.object({ action: z.literal("archiveService"), id: z.string().uuid() }),
  z.object({ action: z.literal("savePortfolio"), id: z.string().uuid().optional(), item: portfolioSchema }),
  z.object({ action: z.literal("deletePortfolio"), id: z.string().uuid() }),
  z.object({ action: z.literal("submit") }),
  z.object({ action: z.literal("publish") }),
  z.object({ action: z.literal("unpublish") })
]);

export type Profile = z.infer<typeof profileSchema>;
export type Service = z.infer<typeof serviceSchema>;
export type Portfolio = z.infer<typeof portfolioSchema>;
export type ShowcaseMutation = z.infer<typeof showcaseMutationSchema>;

/** A beat from «Мои биты»: a portfolio work on sale, managed outside the moderated showcase. */
export const beatInputSchema = z.object({
  title: requiredText(120),
  coverUrl: optionalPhotoUrl,
  author: requiredText(160),
  genre: optionalText(60),
  bpm: z.number().int().min(1).max(999).nullable().optional(),
  musicalKey: optionalText(24),
  url: z.union([z.literal(""), photoUrl]).default("")
});
export type BeatInput = z.infer<typeof beatInputSchema>;

export const beatSettingsInputSchema = z.object({
  licenses: z.array(licenseSchema).max(6),
  licensor: text(160).default(""),
  rulesAccepted: z.boolean()
});

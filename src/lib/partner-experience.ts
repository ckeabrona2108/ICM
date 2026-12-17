import { z } from "zod";
import {
  partnerDetailsDraftSchema,
  profileSchema,
  SPECIALTIES,
} from "./partner-showcase-schema";

const line = z.string().max(200);
export const surveySchema = z
  .object({
    artists: line,
    releases: line,
    team: line,
    orders: line,
    tools: z.string().max(500),
    catalogue: line,
    distribution: line,
    needs: z.string().max(800),
    years: line,
    releaseMode: z.enum(["own", "clients", "planning", "none"]),
    releaseChannel: z.enum(["icecreammusic", "other", "multiple", "direct"]),
  })
  .partial()
  .strict();
export type Survey = z.infer<typeof surveySchema>;

export function setupPath(specialties: string[], survey: Survey) {
  const distribution =
    specialties.some((s) =>
      ["Музыкальный лейбл", "Дистрибьютор"].includes(s),
    ) ||
    Boolean(
      (survey.releaseMode && survey.releaseMode !== "none") ||
      survey.releases ||
      survey.tools?.includes("Дистрибуция"),
    );
  // Only steps that ask something. The cabinet look, file tips and Legacy were read-only screens and
  // made the path long; they live on their own pages («Оформление», «Карьера партнёра»).
  return [
    1,
    0,
    2,
    ...(distribution ? [11] : []),
    3,
    ...(specialties.includes("Студия звукозаписи") ? [8] : []),
    9,
    10,
    5,
    4,
    6,
    14,
  ];
}

/** Steps a partner can skip: everything but the brand, the specialties, the contacts and the summary. */
export const REQUIRED_STEPS = [0, 1, 6, 14];

export const experienceDraft = z
  .object({
    step: z.number().int().min(0).max(14),
    name: line,
    city: line,
    country: line,
    languages: z.string().max(520),
    links: z.string().max(5100),
    workMode: z.enum(["online", "offline", "hybrid"]),
    specialties: z.array(z.enum(SPECIALTIES)).max(SPECIALTIES.length),
    genres: z.array(line).max(12),
    experience: line.nullable(),
    logoUrl: profileSchema.shape.logoUrl,
    coverUrl: profileSchema.shape.coverUrl,
    editedSummary: line.optional(),
    editedBio: z.string().max(4000).optional(),
    telegram: line,
    contactEmail: line,
    phone: line,
    vk: line.optional(),
    survey: surveySchema,
    details: partnerDetailsDraftSchema,
    services: z
      .array(
        z.object({
          id: line,
          title: line,
          category: line,
          summary: z.string().max(240),
          price: line,
          amount: z.number().nullable(),
          priceType: z.enum(["fixed", "from", "hourly", "quote", "free"]),
          turnaround: line,
          revisions: z.number().optional(),
          currency: z.enum(["RUB", "USD", "EUR"]).optional(),
          included: z.string().max(2000).optional(),
          requirements: z.string().max(2000).optional(),
          on: z.boolean(),
        }),
      )
      .max(50),
  })
  .strict();
export type ExperienceDraft = z.infer<typeof experienceDraft>;

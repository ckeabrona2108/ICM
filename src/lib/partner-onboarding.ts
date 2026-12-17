import type { Prisma, PrismaClient } from "@prisma/client";

import { SPECIALTIES } from "@/lib/partner-showcase-schema";
import { hasPartnerStudioWorkspace } from "@/lib/partner-studio";

/**
 * The legacy first-visit survey and the editable partner setup use the same platform_settings row.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export class PartnerOnboardingError extends Error {}

export const ONBOARDING_API_OPTIONS = [
  { id: "yes", label: "Да, нужно" },
  { id: "later", label: "Возможно, позже" },
  { id: "no", label: "Нет, не нужно" }
] as const;

export const ONBOARDING_RELEASE_OPTIONS = ["1–4", "5–10", "10–20", "20–50", "50+"] as const;
export const ONBOARDING_ARTIST_OPTIONS = ["1–3", "4–10", "11–30", "30+"] as const;
export const PARTNER_RELEASE_MODES = [
  { id: "own", label: "Выпускаю свою музыку", description: "Свои синглы, EP и альбомы" },
  { id: "clients", label: "Выпускаю других артистов", description: "Каталог лейбла или работа с клиентами" },
  { id: "planning", label: "Планирую первый релиз", description: "Релизы ещё не выходили" },
  { id: "none", label: "Пока не выпускаю", description: "Работаю с услугами или записью" }
] as const;
export const PARTNER_RELEASE_CHANNELS = [
  { id: "icecreammusic", label: "ICECREAMMUSIC" },
  { id: "other", label: "Другой дистрибьютор" },
  { id: "multiple", label: "Несколько дистрибьюторов" },
  { id: "direct", label: "Самостоятельно" }
] as const;
export const PARTNER_STUDIO_SPECIALTY = "Студия звукозаписи";

export type OnboardingApiAnswer = (typeof ONBOARDING_API_OPTIONS)[number]["id"];
export type PartnerReleaseMode = (typeof PARTNER_RELEASE_MODES)[number]["id"];
export type PartnerReleaseChannel = (typeof PARTNER_RELEASE_CHANNELS)[number]["id"];
export type PartnerSpecialty = (typeof SPECIALTIES)[number];

export interface PartnerOnboarding {
  completedAt: string;
  brandName: string;
  wantsApi: OnboardingApiAnswer | null;
  releasesPerMonth: string | null;
  artistsPerMonth: string | null;
  specialties: PartnerSpecialty[];
  releaseMode: PartnerReleaseMode | null;
  releaseChannel: PartnerReleaseChannel | null;
  /** "skipped": closed the welcome without answering. */
  skipped: boolean;
}

const keyFor = (partnerId: string) => `partner_onboarding:${partnerId}`;

function pick<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  const text = String(value ?? "").trim();
  return (allowed as readonly string[]).includes(text) ? (text as T) : null;
}

function pickSpecialties(input: unknown): PartnerSpecialty[] {
  if (!Array.isArray(input)) return [];
  return SPECIALTIES.filter((specialty) => input.includes(specialty));
}

export function normalizeOnboarding(
  input: Record<string, unknown> | null | undefined,
  params: { currentBrandName: string; now?: Date }
): PartnerOnboarding {
  const source = input ?? {};
  const skipped = source.skipped === true;
  const brandName = String(source.brandName ?? "")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 80);
  if (!skipped && brandName.length < 2) throw new PartnerOnboardingError("Введите имя или название партнёра.");
  return {
    completedAt: (params.now ?? new Date()).toISOString(),
    brandName: skipped ? params.currentBrandName : brandName,
    wantsApi: skipped ? null : pick(source.wantsApi, ONBOARDING_API_OPTIONS.map((option) => option.id)),
    releasesPerMonth: skipped ? null : pick(source.releasesPerMonth, ONBOARDING_RELEASE_OPTIONS),
    artistsPerMonth: skipped ? null : pick(source.artistsPerMonth, ONBOARDING_ARTIST_OPTIONS),
    specialties: pickSpecialties(source.specialties),
    releaseMode: pick(source.releaseMode, PARTNER_RELEASE_MODES.map((option) => option.id)),
    releaseChannel: pick(source.releaseChannel, PARTNER_RELEASE_CHANNELS.map((option) => option.id)),
    skipped
  };
}

function parseStored(value: unknown): PartnerOnboarding | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.completedAt !== "string") return null;
  return {
    completedAt: row.completedAt,
    brandName: String(row.brandName ?? ""),
    wantsApi: pick(row.wantsApi, ONBOARDING_API_OPTIONS.map((option) => option.id)),
    releasesPerMonth: pick(row.releasesPerMonth, ONBOARDING_RELEASE_OPTIONS),
    artistsPerMonth: pick(row.artistsPerMonth, ONBOARDING_ARTIST_OPTIONS),
    specialties: pickSpecialties(row.specialties),
    releaseMode: pick(row.releaseMode, PARTNER_RELEASE_MODES.map((option) => option.id)),
    releaseChannel: pick(row.releaseChannel, PARTNER_RELEASE_CHANNELS.map((option) => option.id)),
    skipped: row.skipped === true
  };
}

export async function readPartnerOnboarding(db: Db, partnerId: string): Promise<PartnerOnboarding | null> {
  const row = await db.platform_settings
    .findUnique({ where: { key: keyFor(partnerId) }, select: { value_json: true } })
    .catch(() => null);
  return parseStored(row?.value_json);
}

export async function readPartnerStudioAvailability(db: Db, partnerId: string, onboarding?: PartnerOnboarding | null) {
  const profile = onboarding === undefined ? await readPartnerOnboarding(db, partnerId) : onboarding;
  return Boolean(profile?.specialties.includes(PARTNER_STUDIO_SPECIALTY)) || await hasPartnerStudioWorkspace(db, partnerId);
}

/** Every partner's answers at once, for the admin list. */
export async function readAllPartnerOnboardings(db: Db): Promise<Map<string, PartnerOnboarding>> {
  const rows = await db.platform_settings
    .findMany({ where: { key: { startsWith: "partner_onboarding:" } }, select: { key: true, value_json: true } })
    .catch(() => []);
  const map = new Map<string, PartnerOnboarding>();
  for (const row of rows) {
    const value = parseStored(row.value_json);
    if (value) map.set(row.key.slice("partner_onboarding:".length), value);
  }
  return map;
}

/** Saves the answers and, unless skipped, the label name the partner typed. */
export async function completePartnerOnboarding(
  db: Db,
  params: { partnerId: string; userId: string; currentBrandName: string; input: Record<string, unknown> | null }
): Promise<PartnerOnboarding> {
  const prior = await readPartnerOnboarding(db, params.partnerId);
  const value = normalizeOnboarding({
    specialties: prior?.specialties,
    releaseMode: prior?.releaseMode,
    releaseChannel: prior?.releaseChannel,
    ...params.input
  }, { currentBrandName: params.currentBrandName });
  if (!value.skipped && value.brandName !== params.currentBrandName) {
    await db.$executeRawUnsafe(
      `UPDATE icecream.partner_accounts SET brand_name = $2, updated_at = now() WHERE id = $1::uuid`,
      params.partnerId,
      value.brandName
    );
  }
  const json = value as unknown as Prisma.InputJsonValue;
  await db.platform_settings.upsert({
    where: { key: keyFor(params.partnerId) },
    create: { id: globalThis.crypto.randomUUID(), key: keyFor(params.partnerId), value_json: json, updated_by_id: params.userId },
    update: { value_json: json, updated_by_id: params.userId }
  });
  return value;
}

export function describeOnboarding(value: PartnerOnboarding): string {
  if (value.skipped) return "Пропустил опрос";
  const api = ONBOARDING_API_OPTIONS.find((option) => option.id === value.wantsApi)?.label;
  return [
    api ? `API: ${api.toLowerCase()}` : null,
    value.releasesPerMonth ? `релизов в месяц: ${value.releasesPerMonth}` : null,
    value.artistsPerMonth ? `артистов в месяц: ${value.artistsPerMonth}` : null,
    PARTNER_RELEASE_MODES.find(({ id }) => id === value.releaseMode)?.label,
    PARTNER_RELEASE_CHANNELS.find(({ id }) => id === value.releaseChannel)?.label,
    value.specialties.length ? value.specialties.join(", ") : null
  ]
    .filter(Boolean)
    .join(" · ");
}

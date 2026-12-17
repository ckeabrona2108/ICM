import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

import type { PartnerAccount } from "@/lib/partner-account";
import { cabinetDefaults, STUDIO_BACKGROUND, type CabinetAppearance } from "@/lib/partner-appearance";
import { parseShowcasePhotoPath } from "@/lib/partner-showcase-photo";

type Db = Pick<PrismaClient, "platform_settings">;
const keyFor = (id: string) => `partner_appearance:${id}`;

export function appearanceSchema(partner: PartnerAccount) {
  const owned = (url: string) => parseShowcasePhotoPath(url)?.partnerId === partner.id;
  return z.object({
    logoUrl: z.string().max(1000).refine(url => url === partner.logoUrl || owned(url)).nullable(),
    coverUrl: z.string().max(1000).refine(url => url === partner.coverUrl || url === STUDIO_BACKGROUND || owned(url)).nullable(),
    theme: z.enum(["light", "dark"]),
    accentColor: z.string().regex(/^#[0-9a-f]{6}$/iu),
    shade: z.number().int().min(45).max(95),
    blur: z.number().int().min(0).max(20),
    position: z.enum(["top", "center", "bottom"]),
    glow: z.number().int().min(0).max(100)
  }).strict();
}

export async function readCabinetAppearance(db: Db, partner: PartnerAccount): Promise<CabinetAppearance> {
  const defaults = cabinetDefaults(partner);
  const row = await db.platform_settings.findUnique({ where: { key: keyFor(partner.id) }, select: { value_json: true } });
  if (!row) return defaults;
  const parsed = appearanceSchema(partner).partial().safeParse(row.value_json);
  return parsed.success ? { ...defaults, ...parsed.data } : defaults;
}

// Keep admin defaults live for every field the partner has not customised.
export async function saveCabinetAppearance(db: Db, partner: PartnerAccount, appearance: CabinetAppearance) {
  const defaults = cabinetDefaults(partner);
  const overrides = { ...appearance } as Partial<CabinetAppearance>;
  for (const key of Object.keys(defaults) as (keyof CabinetAppearance)[]) {
    if (appearance[key] === defaults[key]) delete overrides[key];
  }
  const key = keyFor(partner.id);
  if (!Object.keys(overrides).length) {
    await db.platform_settings.deleteMany({ where: { key } });
    return;
  }
  const data = { value_json: overrides, updated_by_id: partner.userId };
  await db.platform_settings.upsert({
    where: { key }, create: { id: globalThis.crypto.randomUUID(), key, ...data }, update: data
  });
}

// Never use this overlay on login, public studio or published showcase pages.
export async function withCabinetAppearance(db: Db, partner: PartnerAccount | null) {
  if (!partner) return null;
  const defaults = cabinetDefaults(partner);
  const appearance = process.env.PARTNERS_V2_ENABLED === "true"
    ? await readCabinetAppearance(db, partner).catch(() => defaults)
    : defaults;
  // A light theme saved earlier (by the partner or in the admin) is shown dark: there is no light cabinet any more.
  return { ...partner, ...appearance, theme: "dark" as const };
}

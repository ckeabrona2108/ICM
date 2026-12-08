import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Features still in development that a partner asked for first (API, White Label): a platform_settings
 * row per partner, shown to the admin next to the partner.
 */
type Db = PrismaClient | Prisma.TransactionClient;

export const PARTNER_FEATURES = ["api", "whiteLabel"] as const;
export type PartnerFeature = (typeof PARTNER_FEATURES)[number];
export const PARTNER_FEATURE_LABEL: Record<PartnerFeature, string> = { api: "API", whiteLabel: "White Label" };

export type PartnerInterest = Partial<Record<PartnerFeature, string>>;

const keyFor = (partnerId: string) => `partner_feature_interest:${partnerId}`;

export function isPartnerFeature(value: unknown): value is PartnerFeature {
  return (PARTNER_FEATURES as readonly unknown[]).includes(value);
}

function parse(value: unknown): PartnerInterest {
  if (!value || typeof value !== "object") return {};
  const row = value as Record<string, unknown>;
  const result: PartnerInterest = {};
  for (const feature of PARTNER_FEATURES) if (typeof row[feature] === "string") result[feature] = row[feature] as string;
  return result;
}

export async function readPartnerInterest(db: Db, partnerId: string): Promise<PartnerInterest> {
  const row = await db.platform_settings.findUnique({ where: { key: keyFor(partnerId) }, select: { value_json: true } }).catch(() => null);
  return parse(row?.value_json);
}

export async function readAllPartnerInterests(db: Db): Promise<Map<string, PartnerInterest>> {
  const rows = await db.platform_settings
    .findMany({ where: { key: { startsWith: "partner_feature_interest:" } }, select: { key: true, value_json: true } })
    .catch(() => []);
  return new Map(rows.map((row) => [row.key.slice("partner_feature_interest:".length), parse(row.value_json)]));
}

/** Turns the partner's interest in a feature on (with the moment) or off. */
export async function setPartnerInterest(
  db: Db,
  params: { partnerId: string; userId: string; feature: PartnerFeature; on: boolean; now?: Date }
): Promise<PartnerInterest> {
  const current = await readPartnerInterest(db, params.partnerId);
  const next: PartnerInterest = { ...current };
  if (params.on) next[params.feature] = current[params.feature] ?? (params.now ?? new Date()).toISOString();
  else delete next[params.feature];
  const json = next as Prisma.InputJsonValue;
  await db.platform_settings.upsert({
    where: { key: keyFor(params.partnerId) },
    create: { id: globalThis.crypto.randomUUID(), key: keyFor(params.partnerId), value_json: json, updated_by_id: params.userId },
    update: { value_json: json, updated_by_id: params.userId }
  });
  return next;
}

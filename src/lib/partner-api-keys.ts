import { createHash, randomBytes } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * API keys of a partner platform. The key is shown once; we keep only its sha256. A test key
 * reads everything but never changes anything (writes answer as if done, with "test": true).
 */
export type PartnerApiKeyMode = "live" | "test";

export interface PartnerApiKeyItem {
  id: string;
  name: string;
  mode: PartnerApiKeyMode;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export class PartnerApiKeyError extends Error {}

export const MAX_ACTIVE_KEYS = 10;
const KEY_PATTERN = /^icm_(live|test)_[A-Za-z0-9_-]{43}$/u;

export function hashPartnerApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export function generatePartnerApiKey(mode: PartnerApiKeyMode): { key: string; prefix: string; hash: string } {
  const key = `icm_${mode}_${randomBytes(32).toString("base64url")}`;
  return { key, prefix: key.slice(0, 16), hash: hashPartnerApiKey(key) };
}

function isTableMissing(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes("partner_api_keys") && (message.includes("42P01") || /does not exist/iu.test(message));
}

type KeyRow = { id: string; name: string; mode: string; key_prefix: string; created_at: Date; last_used_at: Date | null; revoked_at: Date | null };

const mapKey = (row: KeyRow): PartnerApiKeyItem => ({
  id: row.id,
  name: row.name,
  mode: row.mode === "test" ? "test" : "live",
  prefix: row.key_prefix,
  createdAt: row.created_at.toISOString(),
  lastUsedAt: row.last_used_at?.toISOString() ?? null,
  revokedAt: row.revoked_at?.toISOString() ?? null
});

export async function listPartnerApiKeys(db: Db, partnerId: string): Promise<PartnerApiKeyItem[]> {
  try {
    const rows = await db.$queryRawUnsafe<KeyRow[]>(
      `SELECT id::text AS id, name, mode, key_prefix, created_at, last_used_at, revoked_at
         FROM icecream.partner_api_keys WHERE partner_id = $1::uuid
        ORDER BY revoked_at IS NOT NULL, created_at DESC LIMIT 50`,
      partnerId
    );
    return rows.map(mapKey);
  } catch (error) {
    if (isTableMissing(error)) return [];
    throw error;
  }
}

/** A new key; the whole key is returned only here. */
export async function createPartnerApiKey(
  db: Db,
  params: { partnerId: string; name: unknown; mode: unknown }
): Promise<{ item: PartnerApiKeyItem; key: string }> {
  const name = typeof params.name === "string" ? params.name.replace(/\s+/gu, " ").trim().slice(0, 80) : "";
  if (name.length < 2) throw new PartnerApiKeyError("Назовите ключ, например «Сайт на Tilda».");
  const mode: PartnerApiKeyMode = params.mode === "test" ? "test" : "live";
  const active = await db.$queryRawUnsafe<Array<{ count: bigint | number }>>(
    `SELECT count(*) AS count FROM icecream.partner_api_keys WHERE partner_id = $1::uuid AND revoked_at IS NULL`,
    params.partnerId
  );
  if (Number(active[0]?.count ?? 0) >= MAX_ACTIVE_KEYS) throw new PartnerApiKeyError(`Не больше ${MAX_ACTIVE_KEYS} действующих ключей: отзовите ненужный.`);
  const generated = generatePartnerApiKey(mode);
  const rows = await db.$queryRawUnsafe<KeyRow[]>(
    `INSERT INTO icecream.partner_api_keys (partner_id, name, mode, key_prefix, key_hash)
     VALUES ($1::uuid, $2, $3, $4, $5)
     RETURNING id::text AS id, name, mode, key_prefix, created_at, last_used_at, revoked_at`,
    params.partnerId,
    name,
    mode,
    generated.prefix,
    generated.hash
  );
  return { item: mapKey(rows[0]!), key: generated.key };
}

export async function revokePartnerApiKey(db: Db, params: { partnerId: string; keyId: string }): Promise<boolean> {
  const count = await db.$executeRawUnsafe(
    `UPDATE icecream.partner_api_keys SET revoked_at = now() WHERE id = $1::uuid AND partner_id = $2::uuid AND revoked_at IS NULL`,
    params.keyId,
    params.partnerId
  );
  return count > 0;
}

export interface PartnerApiKeyIdentity {
  keyId: string;
  partnerId: string;
  mode: PartnerApiKeyMode;
}

/** "Authorization: Bearer icm_live_…" → the key's partner, or null for a missing, wrong or revoked key. */
export async function authenticatePartnerApiKey(db: Db, authorization: string | null): Promise<PartnerApiKeyIdentity | null> {
  const key = authorization?.match(/^Bearer\s+(\S+)$/iu)?.[1] ?? "";
  if (!KEY_PATTERN.test(key)) return null;
  try {
    const rows = await db.$queryRawUnsafe<Array<{ id: string; partner_id: string; mode: string; last_used_at: Date | null }>>(
      `SELECT id::text AS id, partner_id::text AS partner_id, mode, last_used_at FROM icecream.partner_api_keys
        WHERE key_hash = $1 AND revoked_at IS NULL LIMIT 1`,
      hashPartnerApiKey(key)
    );
    const row = rows[0];
    if (!row) return null;
    // Last use is shown to the partner; once a minute is precise enough and spares the table.
    if (!row.last_used_at || Date.now() - row.last_used_at.getTime() > 60_000) {
      await db.$executeRawUnsafe(`UPDATE icecream.partner_api_keys SET last_used_at = now() WHERE id = $1::uuid`, row.id).catch(() => undefined);
    }
    return { keyId: row.id, partnerId: row.partner_id, mode: row.mode === "test" ? "test" : "live" };
  } catch (error) {
    if (isTableMissing(error)) return null;
    throw error;
  }
}

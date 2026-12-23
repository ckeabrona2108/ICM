/**
 * Short smart links of partner releases: <slug>.icecreammusic.net/<code>, e.g. slattrecords.icecreammusic.net/7K2D9Q.
 *
 * Every release of a partner gets one random 6-character code (no 0/O/1/I, not sequential, so the
 * catalogue cannot be walked). The code never changes. While the partner cabinet is on, the link shows
 * the smart link page in the label's brand: its logo, name and links, with ICECREAMMUSIC only in the
 * address. When the cabinet is off the same link moves to the usual /l/<slug> page, and turning the
 * cabinet back on restores the brand: views and clicks are counted per release, so no statistics are lost.
 *
 * Codes live in icecream.partner_short_links (created by hand on prod, migration
 * 20261209120000_partner_short_links); a missing table means "no short links yet". The label's links
 * are a platform_settings row per partner ("partner_links:<partner id>").
 */
import type { Prisma, PrismaClient } from "@prisma/client";

import { partnerHostFor } from "@/lib/partner-account";
import { PARTNER_LINK_KINDS, type PartnerLinks } from "@/lib/partner-link-kinds";

type Db = PrismaClient | Prisma.TransactionClient;

export const SHORT_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const SHORT_CODE_LENGTH = 6;
const SHORT_CODE_PATTERN = new RegExp(`^[${SHORT_CODE_ALPHABET}]{${SHORT_CODE_LENGTH}}$`, "u");

/** "7k2d9q" → "7K2D9Q"; null for anything that cannot be a code. */
export function normalizeShortCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return SHORT_CODE_PATTERN.test(code) ? code : null;
}

export function generateShortCode(random: (max: number) => number = randomIndex): string {
  let code = "";
  for (let index = 0; index < SHORT_CODE_LENGTH; index += 1) code += SHORT_CODE_ALPHABET[random(SHORT_CODE_ALPHABET.length)];
  return code;
}

function randomIndex(max: number): number {
  const bytes = new Uint32Array(1);
  globalThis.crypto.getRandomValues(bytes);
  return bytes[0] % max;
}

export function partnerShortUrl(partnerSlug: string, code: string): string {
  return `https://${partnerHostFor(partnerSlug)}/${code}`;
}

function isShortLinksTableMissing(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes("partner_short_links") && (message.includes("42P01") || /does not exist/iu.test(message));
}

async function readCodes(db: Db, releaseIds: string[]): Promise<Map<string, string>> {
  if (releaseIds.length === 0) return new Map();
  const rows = await db.$queryRawUnsafe<Array<{ code: string; release_id: string }>>(
    `SELECT code, release_id::text AS release_id FROM icecream.partner_short_links WHERE release_id = ANY($1::uuid[])`,
    releaseIds
  );
  return new Map(rows.map((row) => [row.release_id, row.code]));
}

/** Codes of these releases, creating the missing ones. Empty while the table is not on the database. */
export async function ensurePartnerShortCodes(db: Db, releaseIds: string[]): Promise<Map<string, string>> {
  const ids = Array.from(new Set(releaseIds));
  try {
    const codes = await readCodes(db, ids);
    for (const releaseId of ids) {
      if (codes.has(releaseId)) continue;
      // A clash with another release's code (or a parallel request for this one) inserts nothing: try again, then re-read.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const inserted = await db.$executeRawUnsafe(
          `INSERT INTO icecream.partner_short_links (code, release_id) VALUES ($1, $2::uuid) ON CONFLICT DO NOTHING`,
          generateShortCode(),
          releaseId
        );
        if (inserted > 0) break;
        const again = await readCodes(db, [releaseId]);
        if (again.has(releaseId)) break;
      }
    }
    return await readCodes(db, ids);
  } catch (error) {
    if (isShortLinksTableMissing(error)) return new Map();
    throw error;
  }
}

/** The release behind a code, with its owner and the slug of its smart link page (null if it has none yet). */
export async function resolvePartnerShortCode(
  db: Db,
  code: string
): Promise<{ releaseId: string; userId: string; promoSlug: string | null } | null> {
  const normalized = normalizeShortCode(code);
  if (!normalized) return null;
  try {
    const rows = await db.$queryRawUnsafe<Array<{ release_id: string; user_id: string; slug: string | null }>>(
      `SELECT l.release_id::text AS release_id, r."userId"::text AS user_id,
              (SELECT p."shortName" FROM icecream.promo_links p WHERE p."releaseId" = l.release_id LIMIT 1) AS slug
         FROM icecream.partner_short_links l
         JOIN icecream."release" r ON r.id = l.release_id
        WHERE l.code = $1`,
      normalized
    );
    const row = rows[0];
    return row ? { releaseId: row.release_id, userId: row.user_id, promoSlug: row.slug } : null;
  } catch (error) {
    if (isShortLinksTableMissing(error)) return null;
    throw error;
  }
}

// ---------- the label's own links on its pages ----------

export { PARTNER_LINK_KINDS, PARTNER_LINK_LABEL, type PartnerLinkKind, type PartnerLinks } from "@/lib/partner-link-kinds";

const linksKey = (partnerId: string) => `partner_links:${partnerId}`;

/** "t.me/label" → "https://t.me/label"; only http(s) addresses, at most 300 characters. */
export function normalizePartnerLinkUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, 300);
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//iu.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function normalizePartnerLinks(value: unknown): PartnerLinks {
  const source = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const links: PartnerLinks = {};
  for (const kind of PARTNER_LINK_KINDS) {
    const url = normalizePartnerLinkUrl(source[kind]);
    if (url) links[kind] = url;
  }
  return links;
}

export async function readPartnerLinks(db: Db, partnerId: string): Promise<PartnerLinks> {
  const row = await db.platform_settings
    .findUnique({ where: { key: linksKey(partnerId) }, select: { value_json: true } })
    .catch(() => null);
  return normalizePartnerLinks(row?.value_json);
}

export async function writePartnerLinks(db: Db, params: { partnerId: string; userId: string; links: unknown }): Promise<PartnerLinks> {
  const links = normalizePartnerLinks(params.links);
  const json = links as Prisma.InputJsonValue;
  await db.platform_settings.upsert({
    where: { key: linksKey(params.partnerId) },
    create: { id: globalThis.crypto.randomUUID(), key: linksKey(params.partnerId), value_json: json, updated_by_id: params.userId },
    update: { value_json: json, updated_by_id: params.userId }
  });
  return links;
}

/** The partner changes its own logo (shown in the cabinet and on its smart links); null removes it. */
export async function updatePartnerLogo(db: Db, partnerId: string, logoUrl: string | null): Promise<void> {
  await db.$executeRawUnsafe(
    `UPDATE icecream.partner_accounts SET logo_url = $2, updated_at = now() WHERE id = $1::uuid`,
    partnerId,
    logoUrl
  );
}

/** Short addresses of these releases for an active partner (creating missing codes); empty for anyone else. */
export async function partnerShortUrlsFor(
  db: Db,
  partner: { slug: string; status: string } | null,
  releaseIds: string[]
): Promise<Map<string, string>> {
  if (!partner || partner.status !== "active" || releaseIds.length === 0) return new Map();
  const codes = await ensurePartnerShortCodes(db, releaseIds);
  return new Map(Array.from(codes, ([releaseId, code]) => [releaseId, partnerShortUrl(partner.slug, code)]));
}

/** The label whose short links a user shares: his own partner account, or the label he releases with. */
export async function shortLinkPartnerFor(db: Db, userId: string): Promise<{ slug: string; status: string; brandName: string } | null> {
  const { getActivePartnerAccount, getActivePartnerById } = await import("@/lib/partner-account");
  const own = await getActivePartnerAccount(db as never, userId).catch(() => null);
  if (own) return own;
  const { getPartnerPlatformMember } = await import("@/lib/partner-platform");
  const member = await getPartnerPlatformMember(db as never, userId).catch(() => null);
  return member ? getActivePartnerById(db as never, member.partnerId).catch(() => null) : null;
}

/**
 * Partner subcabinet (stage 1 of the partner program).
 *
 * A partner is an ordinary account with partner mode on: it uploads its artists' releases for free
 * through the usual wizard, ICECREAMMUSIC keeps a fixed 10% of royalties (tier "label": 0%), and the
 * cabinet carries the partner's name, logo and colour, with a landing at <slug>.icecreammusic.net.
 *
 * At least PARTNER_MONTHLY_MINIMUM releases must be accepted by moderation each calendar month
 * (Moscow time). One month short is a warning; a second month short in a row switches partner mode
 * off: the account stays with all its releases and pays for new ones by the usual tariffs.
 *
 * The table is created by hand on prod (prisma/migrations/20261208120000_partner_accounts), so every
 * reader treats a missing table as "no partners".
 */
import type { Prisma, PrismaClient } from "@prisma/client";

import { isPrismaTableMissingError } from "@/lib/prisma-errors";

export const PARTNER_MONTHLY_MINIMUM = 5;
export const PARTNER_ROOT_DOMAIN = "icecreammusic.net";
export const PARTNER_DEFAULT_ACCENT = "#7b3df5";

export type PartnerTier = "standard" | "label";
export type PartnerStatus = "active" | "disabled";

export interface PartnerAccount {
  id: string;
  userId: string;
  slug: string;
  brandName: string;
  logoUrl: string | null;
  accentColor: string;
  tagline: string | null;
  tier: PartnerTier;
  status: PartnerStatus;
  warnedMonth: string | null;
  checkedMonth: string | null;
  disabledAt: string | null;
  disabledReason: string | null;
  createdAt: string;
}

type Db = PrismaClient | Prisma.TransactionClient;

type PartnerRow = {
  id: string;
  user_id: string;
  slug: string;
  brand_name: string;
  logo_url: string | null;
  accent_color: string;
  tagline: string | null;
  tier: string;
  status: string;
  warned_month: string | null;
  checked_month: string | null;
  disabled_at: Date | null;
  disabled_reason: string | null;
  created_at: Date;
};

export class PartnerAccountError extends Error {}

function mapRow(row: PartnerRow): PartnerAccount {
  return {
    id: row.id,
    userId: row.user_id,
    slug: row.slug,
    brandName: row.brand_name,
    logoUrl: row.logo_url,
    accentColor: row.accent_color || PARTNER_DEFAULT_ACCENT,
    tagline: row.tagline,
    tier: row.tier === "label" ? "label" : "standard",
    status: row.status === "disabled" ? "disabled" : "active",
    warnedMonth: row.warned_month,
    checkedMonth: row.checked_month,
    disabledAt: row.disabled_at ? new Date(row.disabled_at).toISOString() : null,
    disabledReason: row.disabled_reason,
    createdAt: new Date(row.created_at).toISOString()
  };
}

/** Raw queries fail with P2010 / SQLSTATE 42P01, which isPrismaTableMissingError (P2021) does not cover. */
export function isPartnerTableMissing(error: unknown): boolean {
  if (isPrismaTableMissingError(error, "partner_accounts")) return true;
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes("partner_accounts") && (message.includes("42P01") || /does not exist/iu.test(message));
}

async function tolerateMissingTable<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (isPartnerTableMissing(error)) return fallback;
    throw error;
  }
}

// ---------- validation ----------

const RESERVED_SLUGS = new Set([
  "www", "api", "admin", "app", "mail", "smtp", "static", "cdn", "s3", "assets", "media", "img", "dev",
  "staging", "test", "beta", "help", "support", "status", "blog", "docs", "pay", "auth", "login", "icm",
  "icecream", "icecreammusic", "partner", "partners"
]);

/** Lowercase latin, digits and inner hyphens, 3–30 characters: a valid DNS label we do not use ourselves. */
export function normalizePartnerSlug(value: unknown): string {
  const slug = String(value ?? "").trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/u.test(slug) || slug.includes("--")) {
    throw new PartnerAccountError("Адрес: 3–30 латинских букв, цифр или дефисов, без дефиса по краям.");
  }
  if (RESERVED_SLUGS.has(slug)) throw new PartnerAccountError("Этот адрес занят под служебный.");
  return slug;
}

export function normalizeAccentColor(value: unknown): string {
  const color = String(value ?? "").trim().toLowerCase();
  if (!color) return PARTNER_DEFAULT_ACCENT;
  if (!/^#[0-9a-f]{6}$/u.test(color)) throw new PartnerAccountError("Цвет нужен в виде #RRGGBB.");
  return color;
}

function normalizeText(value: unknown, max: number, field: string, required = false): string | null {
  const text = String(value ?? "").trim().replace(/\s+/gu, " ");
  if (!text) {
    if (required) throw new PartnerAccountError(`Заполните поле «${field}».`);
    return null;
  }
  if (text.length > max) throw new PartnerAccountError(`«${field}»: не длиннее ${max} символов.`);
  return text;
}

function normalizeLogoUrl(value: unknown): string | null {
  const url = String(value ?? "").trim();
  if (!url) return null;
  if (!/^https:\/\//iu.test(url) && !url.startsWith("/")) {
    throw new PartnerAccountError("Логотип: ссылка https:// или путь на нашем сайте.");
  }
  return url.slice(0, 1000);
}

export function partnerHostFor(slug: string): string {
  return `${slug}.${PARTNER_ROOT_DOMAIN}`;
}

/** "pupkin.icecreammusic.net" → "pupkin"; null for www, the bare domain and anything else. */
export function readPartnerSlugFromHost(host: string | null | undefined): string | null {
  const name = String(host ?? "").split(":")[0].trim().toLowerCase();
  const suffix = `.${PARTNER_ROOT_DOMAIN}`;
  if (!name.endsWith(suffix)) return null;
  const label = name.slice(0, -suffix.length);
  if (!label || label.includes(".") || RESERVED_SLUGS.has(label)) return null;
  return /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/u.test(label) ? label : null;
}

// ---------- reads ----------

const SELECT = `SELECT id, user_id, slug, brand_name, logo_url, accent_color, tagline, tier, status, warned_month,
  checked_month, disabled_at, disabled_reason, created_at FROM icecream.partner_accounts`;

/** The account's partner record, active or not. */
export async function getPartnerAccountByUser(db: Db, userId: string): Promise<PartnerAccount | null> {
  return tolerateMissingTable(async () => {
    const rows = await db.$queryRawUnsafe<PartnerRow[]>(`${SELECT} WHERE user_id = $1::uuid LIMIT 1`, userId);
    return rows[0] ? mapRow(rows[0]) : null;
  }, null);
}

/** The partner record only while partner mode is on. */
export async function getActivePartnerAccount(db: Db, userId: string): Promise<PartnerAccount | null> {
  const account = await getPartnerAccountByUser(db, userId);
  return account?.status === "active" ? account : null;
}

export async function getActivePartnerBySlug(db: Db, slug: string): Promise<PartnerAccount | null> {
  return tolerateMissingTable(async () => {
    const rows = await db.$queryRawUnsafe<PartnerRow[]>(
      `${SELECT} WHERE slug = $1 AND status = 'active' LIMIT 1`,
      slug.toLowerCase()
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }, null);
}

export interface AdminPartnerListItem extends PartnerAccount {
  userName: string;
  userEmail: string;
  acceptedThisMonth: number;
}

export async function listPartnerAccounts(db: Db, now: Date = new Date()): Promise<AdminPartnerListItem[]> {
  return tolerateMissingTable(async () => {
    const rows = await db.$queryRawUnsafe<Array<PartnerRow & { user_name: string; user_email: string }>>(
      `SELECT p.id, p.user_id, p.slug, p.brand_name, p.logo_url, p.accent_color, p.tagline, p.tier, p.status,
         p.warned_month, p.checked_month, p.disabled_at, p.disabled_reason, p.created_at,
         u.name AS user_name, u.email AS user_email
       FROM icecream.partner_accounts p JOIN icecream."user" u ON u.id = p.user_id
       ORDER BY p.status ASC, p.created_at DESC`
    );
    const month = moscowMonth(now);
    const items: AdminPartnerListItem[] = [];
    for (const row of rows) {
      items.push({
        ...mapRow(row),
        userName: row.user_name,
        userEmail: row.user_email,
        acceptedThisMonth: await countAcceptedPartnerReleases(db, row.user_id, month)
      });
    }
    return items;
  }, []);
}

// ---------- writes (admin) ----------

export interface PartnerAccountInput {
  slug: unknown;
  brandName: unknown;
  logoUrl?: unknown;
  accentColor?: unknown;
  tagline?: unknown;
  tier?: unknown;
}

function normalizeInput(input: PartnerAccountInput) {
  return {
    slug: normalizePartnerSlug(input.slug),
    brandName: normalizeText(input.brandName, 80, "Название", true) as string,
    logoUrl: normalizeLogoUrl(input.logoUrl),
    accentColor: normalizeAccentColor(input.accentColor),
    tagline: normalizeText(input.tagline, 160, "Подпись"),
    tier: (input.tier === "label" ? "label" : "standard") as PartnerTier
  };
}

async function assertSlugFree(db: Db, slug: string, exceptId?: string) {
  const rows = await db.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id FROM icecream.partner_accounts WHERE slug = $1 LIMIT 1`,
    slug
  );
  if (rows[0] && rows[0].id !== exceptId) throw new PartnerAccountError(`Адрес ${partnerHostFor(slug)} уже занят.`);
}

/**
 * Turns partner mode on for an account, or back on (with new settings) after it was switched off.
 * The current month is marked as checked: the first partial month never counts toward the minimum.
 */
export async function enablePartnerAccount(
  db: Db,
  params: { userId: string; adminId: string; input: PartnerAccountInput }
): Promise<PartnerAccount> {
  const value = normalizeInput(params.input);
  const user = await db.user.findUnique({ where: { id: params.userId }, select: { id: true } });
  if (!user) throw new PartnerAccountError("Пользователь не найден.");
  const existing = await getPartnerAccountByUser(db, params.userId);
  await assertSlugFree(db, value.slug, existing?.id);

  if (existing) {
    await db.$executeRawUnsafe(
      `UPDATE icecream.partner_accounts SET slug = $2, brand_name = $3, logo_url = $4, accent_color = $5, tagline = $6,
         tier = $7, status = 'active', warned_month = NULL, disabled_at = NULL, disabled_reason = NULL,
         checked_month = $8, updated_at = now()
       WHERE id = $1::uuid`,
      existing.id, value.slug, value.brandName, value.logoUrl, value.accentColor, value.tagline, value.tier,
      moscowMonth(new Date())
    );
  } else {
    await db.$executeRawUnsafe(
      `INSERT INTO icecream.partner_accounts
         (user_id, slug, brand_name, logo_url, accent_color, tagline, tier, created_by, checked_month)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::uuid, $9)`,
      params.userId, value.slug, value.brandName, value.logoUrl, value.accentColor, value.tagline, value.tier,
      params.adminId, moscowMonth(new Date())
    );
  }
  const saved = await getPartnerAccountByUser(db, params.userId);
  if (!saved) throw new PartnerAccountError("Не удалось сохранить партнёра.");
  return saved;
}

/** Brand settings only; the status does not change. */
export async function updatePartnerBranding(db: Db, partnerId: string, input: PartnerAccountInput): Promise<void> {
  const value = normalizeInput(input);
  await assertSlugFree(db, value.slug, partnerId);
  await db.$executeRawUnsafe(
    `UPDATE icecream.partner_accounts SET slug = $2, brand_name = $3, logo_url = $4, accent_color = $5, tagline = $6,
       tier = $7, updated_at = now() WHERE id = $1::uuid`,
    partnerId, value.slug, value.brandName, value.logoUrl, value.accentColor, value.tagline, value.tier
  );
}

export async function disablePartnerAccount(db: Db, partnerId: string, reason: string): Promise<void> {
  await db.$executeRawUnsafe(
    `UPDATE icecream.partner_accounts SET status = 'disabled', disabled_at = now(), disabled_reason = $2,
       updated_at = now() WHERE id = $1::uuid`,
    partnerId, reason.slice(0, 40)
  );
}

// ---------- monthly minimum ----------

const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;

/** "2026-12" for a moment, in Moscow time. */
export function moscowMonth(now: Date): string {
  return new Date(now.getTime() + MOSCOW_OFFSET_MS).toISOString().slice(0, 7);
}

export function shiftMonth(month: string, delta: number): string {
  const [year, monthIndex] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthIndex - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

export function previousMoscowMonth(now: Date): string {
  return shiftMonth(moscowMonth(now), -1);
}

/** UTC bounds of a Moscow calendar month. */
export function moscowMonthBounds(month: string): { start: Date; end: Date } {
  const [year, monthIndex] = month.split("-").map(Number);
  return {
    start: new Date(Date.UTC(year, monthIndex - 1, 1) - MOSCOW_OFFSET_MS),
    end: new Date(Date.UTC(year, monthIndex, 1) - MOSCOW_OFFSET_MS)
  };
}

/** Releases sent from the partner account and accepted by moderation within the month. */
export async function countAcceptedPartnerReleases(db: Db, userId: string, month: string): Promise<number> {
  const { start, end } = moscowMonthBounds(month);
  const rows = await db.$queryRawUnsafe<Array<{ n: bigint | number }>>(
    `SELECT count(*) AS n FROM icecream.release
     WHERE "userId" = $1::uuid AND status = 'approved'
       AND roles->'paymentUsage'->>'type' = 'partner_account'
       AND (roles->'timeline'->>'approvedAt') IS NOT NULL
       AND (roles->'timeline'->>'approvedAt')::timestamptz >= $2 AND (roles->'timeline'->>'approvedAt')::timestamptz < $3`,
    userId, start, end
  );
  return Number(rows[0]?.n ?? 0);
}

export type PartnerMonthOutcome = "ok" | "warn" | "disable" | "skip";

/**
 * What a finished month means for a partner. A month the partner did not have in full (mode turned on
 * after it began) is skipped; short of the minimum is a warning, and short again right after a
 * warning switches partner mode off.
 */
export function decidePartnerMonth(params: {
  month: string;
  accepted: number;
  enabledMonth: string;
  warnedMonth: string | null;
}): PartnerMonthOutcome {
  if (params.month <= params.enabledMonth) return "skip";
  if (params.accepted >= PARTNER_MONTHLY_MINIMUM) return "ok";
  return params.warnedMonth === shiftMonth(params.month, -1) ? "disable" : "warn";
}

export interface PartnerMonthlyReport {
  month: string;
  results: Array<{ partnerId: string; userId: string; accepted: number; outcome: PartnerMonthOutcome }>;
}

/**
 * Checks the last finished month for every active partner, once per month. `notify` sends the
 * warning or the switch-off message; it is passed in so the check itself stays testable.
 */
export async function runPartnerMonthlyCheck(
  db: PrismaClient,
  params: {
    now?: Date;
    notify: (event: { partner: PartnerAccount; outcome: "warn" | "disable"; accepted: number; month: string }) => Promise<void>;
  }
): Promise<PartnerMonthlyReport> {
  const now = params.now ?? new Date();
  const month = previousMoscowMonth(now);
  const report: PartnerMonthlyReport = { month, results: [] };
  const rows = await tolerateMissingTable(
    () =>
      db.$queryRawUnsafe<PartnerRow[]>(
        `${SELECT} WHERE status = 'active' AND (checked_month IS NULL OR checked_month < $1)`,
        month
      ),
    [] as PartnerRow[]
  );

  for (const row of rows) {
    const partner = mapRow(row);
    const accepted = await countAcceptedPartnerReleases(db, partner.userId, month);
    const outcome = decidePartnerMonth({
      month,
      accepted,
      enabledMonth: partner.checkedMonth ?? moscowMonth(new Date(partner.createdAt)),
      warnedMonth: partner.warnedMonth
    });
    if (outcome === "disable") {
      await db.$executeRawUnsafe(
        `UPDATE icecream.partner_accounts SET status = 'disabled', disabled_at = now(), disabled_reason = 'monthly_minimum',
           checked_month = $2, updated_at = now() WHERE id = $1::uuid`,
        partner.id, month
      );
    } else {
      await db.$executeRawUnsafe(
        `UPDATE icecream.partner_accounts SET warned_month = $2, checked_month = $3, updated_at = now() WHERE id = $1::uuid`,
        partner.id,
        outcome === "warn" ? month : outcome === "ok" ? null : partner.warnedMonth,
        month
      );
    }
    if (outcome === "warn" || outcome === "disable") {
      await params.notify({ partner, outcome, accepted, month }).catch((error) => {
        console.error("[partner-monthly] notify failed", partner.id, error);
      });
    }
    report.results.push({ partnerId: partner.id, userId: partner.userId, accepted, outcome });
  }
  return report;
}

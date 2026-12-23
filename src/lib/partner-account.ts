/**
 * Partner subcabinet (stage 1 of the partner program).
 *
 * A partner is an ordinary account with partner mode on: it uploads its artists' releases for free
 * through the usual wizard, ICECREAMMUSIC keeps a fixed 10% of royalties (tier "label": 0%), and the
 * cabinet carries the partner's name, logo, colour and background and lives at <slug>.icecreammusic.net/dashboard.
 *
 * At least PARTNER_MONTHLY_MINIMUM releases must be accepted by moderation each calendar month
 * (Moscow time). One month short is a warning; a second month short in a row switches partner mode
 * off: the account stays with all its releases and pays for new ones by the usual tariffs. Months the
 * admin marks as a pause (New Year holidays, when moderation is off) are not counted at all.
 *
 * The table is created by hand on prod (prisma/migrations/20261208120000_partner_accounts), so every
 * reader treats a missing table as "no partners".
 */
import type { Prisma, PrismaClient } from "@prisma/client";

import { isPrismaTableMissingError } from "@/lib/prisma-errors";

export const PARTNER_MONTHLY_MINIMUM = 5;
export const PARTNER_ROOT_DOMAIN = "icecreammusic.net";
export const PARTNER_DEFAULT_ACCENT = "#7b61ff";

/** Cabinet colour scheme the partner's account sees: the usual dark one or a light one. */
export type PartnerTheme = "dark" | "light";
export const PARTNER_THEMES: readonly PartnerTheme[] = ["dark", "light"];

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
  theme: PartnerTheme;
  /** The code every release of the partner carries: set in the admin, or the slug in capitals. */
  releaseCode: string;
  /** The code the admin set by hand; null when the slug-based default is used. */
  customReleaseCode: string | null;
  /** Darkened picture behind the page headers of the cabinet. */
  coverUrl: string | null;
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
  theme: string | null;
  release_code: string | null;
  cover_url: string | null;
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
    theme: row.theme === "light" ? "light" : "dark",
    releaseCode: row.release_code || partnerReleaseCode(row.slug),
    customReleaseCode: row.release_code || null,
    coverUrl: row.cover_url || null,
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
  "www", "api", "admin", "app", "mail", "smtp", "static", "cdn", "s3", "minio", "db", "assets", "media", "img", "dev",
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

function normalizeImageUrl(value: unknown, field = "Логотип"): string | null {
  const url = String(value ?? "").trim();
  if (!url) return null;
  if (!/^https:\/\//iu.test(url) && !url.startsWith("/")) {
    throw new PartnerAccountError(`${field}: ссылка https:// или путь на нашем сайте.`);
  }
  return url.slice(0, 1000);
}

/** The default release code ("Код партнёра" in the wizard) when the admin set none: the slug in capitals. */
export function partnerReleaseCode(slug: string): string {
  return slug.toUpperCase();
}

/** A code set by hand: 3–20 latin capitals, digits or inner hyphens; empty means the default. */
export function normalizePartnerReleaseCode(value: unknown): string | null {
  const code = String(value ?? "").trim().toUpperCase();
  if (!code) return null;
  if (!/^[A-Z0-9](?:[A-Z0-9-]{1,18}[A-Z0-9])$/u.test(code) || code.includes("--")) {
    throw new PartnerAccountError("Код партнёра: 3–20 латинских букв, цифр или дефисов.");
  }
  return code;
}

/**
 * Whether another partner already has this address. The caller checks the format first
 * (normalizePartnerSlug).
 */
export async function partnerAddressTaken(db: Db, slug: string, partnerId: string): Promise<boolean> {
  const rows = await db.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id FROM icecream.partner_accounts WHERE slug = $1 AND id <> $2::uuid LIMIT 1`, slug, partnerId
  );
  return rows.length > 0;
}

/**
 * Moves a partner to a new address after a moderator approved it. The label code on releases was
 * the old address in capitals: it is written down first, so releases keep the code they had.
 */
export async function changePartnerAddress(db: Db, partnerId: string, requested: string): Promise<{ from: string; to: string } | null> {
  const to = normalizePartnerSlug(requested);
  const [row] = await db.$queryRawUnsafe<Array<{ slug: string; release_code: string | null }>>(
    `SELECT slug, to_jsonb(p) ->> 'release_code' AS release_code FROM icecream.partner_accounts p WHERE id = $1::uuid FOR UPDATE`,
    partnerId
  );
  if (!row) throw new PartnerAccountError("Партнёр не найден.");
  if (row.slug === to) return null;
  if (await partnerAddressTaken(db, to, partnerId)) throw new PartnerAccountError(`Адрес ${to} уже у другого партнёра.`);
  const [column] = await db.$queryRawUnsafe<Array<{ ok: number }>>(
    `SELECT 1 AS ok FROM information_schema.columns WHERE table_schema = 'icecream' AND table_name = 'partner_accounts' AND column_name = 'release_code'`
  );
  if (!column) throw new PartnerAccountError("Смена адреса заработает после обновления базы: иначе изменится код лейбла у релизов.");
  await db.$executeRawUnsafe(
    `UPDATE icecream.partner_accounts SET slug = $2, release_code = COALESCE(NULLIF(release_code, ''), upper(slug)), updated_at = now()
     WHERE id = $1::uuid`,
    partnerId, to
  );
  return { from: row.slug, to };
}

export function partnerHostFor(slug: string): string {
  return `${slug}.${PARTNER_ROOT_DOMAIN}`;
}

/**
 * Where the cabinet should be for this account on this host, or null when it already is.
 * An active partner works on its own subdomain; anyone else (a partner switched off included)
 * on the main site. Hosts outside icecreammusic.net (localhost, previews) are left alone.
 */
export function partnerCabinetRedirect(params: {
  host: string | null | undefined;
  path: string;
  partnerSlug: string | null;
}): string | null {
  const name = String(params.host ?? "").split(":")[0].trim().toLowerCase();
  if (name !== PARTNER_ROOT_DOMAIN && !name.endsWith(`.${PARTNER_ROOT_DOMAIN}`)) return null;
  const path = params.path.startsWith("/dashboard") ? params.path : "/dashboard";
  const hostSlug = readPartnerSlugFromHost(name);
  if (params.partnerSlug) {
    return hostSlug === params.partnerSlug ? null : `https://${partnerHostFor(params.partnerSlug)}${path}`;
  }
  return hostSlug ? `https://www.${PARTNER_ROOT_DOMAIN}${path}` : null;
}

/** "pupkin.icecreammusic.net" → "pupkin"; null for www, the bare domain and anything else. */
/**
 * A partner's own domain, connected by us (proxy and certificate): PARTNER_CUSTOM_DOMAINS lists
 * them as "music.label.ru=slug,other.ru=slug2". Read by the middleware too.
 */
let connectedDomains: { at: number; map: Record<string, string> } = { at: 0, map: {} };

/**
 * Domains partners connected themselves (DNS check + certificate, see partner-domain-connect).
 * Kept for a minute; call before readPartnerSlugFromHost on pages a custom domain can open.
 */
export async function refreshConnectedPartnerDomains(db: Db, now: number = Date.now()): Promise<void> {
  if (now - connectedDomains.at < 60_000) return;
  try {
    const rows = await db.$queryRawUnsafe<Array<{ host: string | null; slug: string }>>(
      `SELECT s.value_json->'domain'->>'host' AS host, a.slug
         FROM icecream.platform_settings s
         JOIN icecream.partner_accounts a ON a.id::text = substring(s.key from 18)
        WHERE s.key LIKE 'partner_platform:%' AND s.value_json->'domain'->>'status' = 'active' AND a.status = 'active'`
    );
    connectedDomains = { at: now, map: Object.fromEntries(rows.filter((row) => row.host).map((row) => [row.host!.toLowerCase(), row.slug])) };
  } catch (error) {
    console.error("[partner-account] connected domains unavailable", error);
    connectedDomains = { ...connectedDomains, at: now };
  }
}

export function partnerSlugForCustomDomain(host: string, raw: string | undefined = process.env.PARTNER_CUSTOM_DOMAINS): string | null {
  const connected = connectedDomains.map[host];
  if (connected) return connected;
  if (!raw) return null;
  for (const pair of raw.split(",")) {
    const [domain, slug] = pair.split("=").map((part) => part?.trim().toLowerCase());
    if (domain && slug && domain === host && /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/u.test(slug)) return slug;
  }
  return null;
}

export function readPartnerSlugFromHost(host: string | null | undefined): string | null {
  const name = String(host ?? "").split(":")[0].trim().toLowerCase();
  const custom = partnerSlugForCustomDomain(name);
  if (custom) return custom;
  // A local server answers northline.localhost the same way, so partner addresses can be tried locally.
  if (process.env.NODE_ENV !== "production" && name.endsWith(".localhost")) {
    const local = name.slice(0, -".localhost".length);
    return local && !local.includes(".") && !RESERVED_SLUGS.has(local) && /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/u.test(local) ? local : null;
  }
  const suffix = `.${PARTNER_ROOT_DOMAIN}`;
  if (!name.endsWith(suffix)) return null;
  const label = name.slice(0, -suffix.length);
  if (!label || label.includes(".") || RESERVED_SLUGS.has(label)) return null;
  return /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/u.test(label) ? label : null;
}

// ---------- reads ----------

// theme, release_code and cover_url came in a later migration: reading them through to_jsonb
// keeps reads working before they exist.
const EXTRA_COLUMNS = `to_jsonb(p) ->> 'theme' AS theme, to_jsonb(p) ->> 'release_code' AS release_code,
  to_jsonb(p) ->> 'cover_url' AS cover_url`;
const SELECT = `SELECT p.id, p.user_id, p.slug, p.brand_name, p.logo_url, p.accent_color, p.tagline,
  ${EXTRA_COLUMNS}, p.tier, p.status, p.warned_month,
  p.checked_month, p.disabled_at, p.disabled_reason, p.created_at FROM icecream.partner_accounts p`;

/** The account's partner record, active or not. */
export async function getPartnerAccountByUser(db: Db, userId: string): Promise<PartnerAccount | null> {
  return tolerateMissingTable(async () => {
    const rows = await db.$queryRawUnsafe<PartnerRow[]>(`${SELECT} WHERE p.user_id = $1::uuid LIMIT 1`, userId);
    return rows[0] ? mapRow(rows[0]) : null;
  }, null);
}

/** An active partner by its id (artists of a partner platform know only the partner id). */
export async function getActivePartnerById(db: Db, partnerId: string): Promise<PartnerAccount | null> {
  return tolerateMissingTable(async () => {
    const rows = await db.$queryRawUnsafe<PartnerRow[]>(`${SELECT} WHERE p.id = $1::uuid AND p.status = 'active' LIMIT 1`, partnerId);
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
      `${SELECT} WHERE p.slug = $1 AND p.status = 'active' LIMIT 1`,
      slug.toLowerCase()
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }, null);
}

/** userId → brand name of every active partner: admin lists put these accounts first. */
export async function listActivePartnerBrands(db: Db): Promise<Map<string, string>> {
  return tolerateMissingTable(async () => {
    const rows = await db.$queryRawUnsafe<Array<{ user_id: string; brand_name: string }>>(
      `SELECT user_id, brand_name FROM icecream.partner_accounts WHERE status = 'active'`
    );
    return new Map(rows.map((row) => [String(row.user_id), row.brand_name]));
  }, new Map<string, string>());
}

/** Items of partner accounts first (keeping the order inside both groups). */
export function partnersFirst<T>(items: T[], isPartner: (item: T) => boolean): T[] {
  return [...items.filter(isPartner), ...items.filter((item) => !isPartner(item))];
}

export interface AdminPartnerListItem extends PartnerAccount {
  userName: string;
  userEmail: string;
  acceptedThisMonth: number;
}

export async function listPartnerAccounts(db: Db, now: Date = new Date()): Promise<AdminPartnerListItem[]> {
  return tolerateMissingTable(async () => {
    const rows = await db.$queryRawUnsafe<Array<PartnerRow & { user_name: string; user_email: string }>>(
      `SELECT p.id, p.user_id, p.slug, p.brand_name, p.logo_url, p.accent_color, p.tagline,
         ${EXTRA_COLUMNS}, p.tier, p.status, p.warned_month, p.checked_month, p.disabled_at, p.disabled_reason, p.created_at,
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
  theme?: unknown;
  releaseCode?: unknown;
  coverUrl?: unknown;
  tier?: unknown;
}

function normalizeInput(input: PartnerAccountInput) {
  return {
    slug: normalizePartnerSlug(input.slug),
    brandName: normalizeText(input.brandName, 80, "Название", true) as string,
    logoUrl: normalizeImageUrl(input.logoUrl),
    coverUrl: normalizeImageUrl(input.coverUrl, "Фон"),
    releaseCode: normalizePartnerReleaseCode(input.releaseCode),
    accentColor: normalizeAccentColor(input.accentColor),
    tagline: normalizeText(input.tagline, 160, "Подпись"),
    theme: (input.theme === "light" ? "light" : "dark") as PartnerTheme,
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

/** Two partners never share a release code, whether set by hand or taken from the slug. */
async function assertReleaseCodeFree(db: Db, code: string, exceptId?: string) {
  const rows = await db.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT p.id FROM icecream.partner_accounts p
     WHERE upper(coalesce(nullif(to_jsonb(p) ->> 'release_code', ''), p.slug)) = $1 LIMIT 2`,
    code
  );
  if (rows.some((row) => row.id !== exceptId)) throw new PartnerAccountError(`Код ${code} уже у другого партнёра.`);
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
  await assertReleaseCodeFree(db, value.releaseCode ?? partnerReleaseCode(value.slug), existing?.id);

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
  await savePartnerExtras(db, saved.id, value);
  return (await getPartnerAccountByUser(db, params.userId)) ?? saved;
}

/** Brand settings only; the status does not change. */
export async function updatePartnerBranding(db: Db, partnerId: string, input: PartnerAccountInput): Promise<void> {
  const value = normalizeInput(input);
  await assertSlugFree(db, value.slug, partnerId);
  await assertReleaseCodeFree(db, value.releaseCode ?? partnerReleaseCode(value.slug), partnerId);
  await db.$executeRawUnsafe(
    `UPDATE icecream.partner_accounts SET slug = $2, brand_name = $3, logo_url = $4, accent_color = $5, tagline = $6,
       tier = $7, updated_at = now() WHERE id = $1::uuid`,
    partnerId, value.slug, value.brandName, value.logoUrl, value.accentColor, value.tagline, value.tier
  );
  await savePartnerExtras(db, partnerId, value);
}

/**
 * Separate statement: until migration 20261208150000 adds the columns, saving the defaults
 * (dark theme, no code, no background) passes and anything else fails with a clear message.
 */
async function savePartnerExtras(
  db: Db,
  partnerId: string,
  value: { theme: PartnerTheme; releaseCode: string | null; coverUrl: string | null }
): Promise<void> {
  try {
    await db.$executeRawUnsafe(
      `UPDATE icecream.partner_accounts SET theme = $2, release_code = $3, cover_url = $4 WHERE id = $1::uuid`,
      partnerId,
      value.theme,
      value.releaseCode,
      value.coverUrl
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error ?? "");
    if (!message.includes("42703") && !/column .*(theme|release_code|cover_url)/iu.test(message)) throw error;
    if (value.theme === "dark" && !value.releaseCode && !value.coverUrl) return;
    throw new PartnerAccountError("Тема, свой код и фон появятся после обновления базы: остальное сохранено.");
  }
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

// ---------- plan pauses ----------

const PLAN_PAUSES_KEY = "partner_plan_pauses";

/** Months without the minimum, "2026-12": sorted, unique, at most two years' worth. */
export function normalizePlanPauses(value: unknown): string[] {
  const source = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray((value as { months?: unknown }).months)
      ? (value as { months: unknown[] }).months
      : [];
  const months = source.map((item) => String(item).trim()).filter((item) => /^\d{4}-(0[1-9]|1[0-2])$/u.test(item));
  return [...new Set(months)].sort().slice(-24);
}

/** Months the admin set as a pause of the monthly minimum, for every partner at once. */
export async function readPartnerPlanPauses(db: Db): Promise<string[]> {
  const row = await db.platform_settings
    .findUnique({ where: { key: PLAN_PAUSES_KEY }, select: { value_json: true } })
    .catch(() => null);
  return normalizePlanPauses(row?.value_json);
}

export async function writePartnerPlanPauses(db: Db, params: { months: unknown; adminId: string }): Promise<string[]> {
  const months = normalizePlanPauses(params.months);
  const value = { months } as Prisma.InputJsonValue;
  await db.platform_settings.upsert({
    where: { key: PLAN_PAUSES_KEY },
    create: { id: globalThis.crypto.randomUUID(), key: PLAN_PAUSES_KEY, value_json: value, updated_by_id: params.adminId },
    update: { value_json: value, updated_by_id: params.adminId }
  });
  return months;
}

export type PartnerMonthOutcome = "ok" | "warn" | "disable" | "skip";

/**
 * What a finished month means for a partner. A month the partner did not have in full (mode turned on
 * after it began) or a pause month is skipped; short of the minimum is a warning, and short again
 * right after a warning switches partner mode off. A pause between the two breaks the chain: the
 * month after it can only warn.
 */
export function decidePartnerMonth(params: {
  month: string;
  accepted: number;
  enabledMonth: string;
  warnedMonth: string | null;
  paused?: boolean;
}): PartnerMonthOutcome {
  if (params.month <= params.enabledMonth || params.paused) return "skip";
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
  const paused = (await readPartnerPlanPauses(db)).includes(month);
  const rows = await tolerateMissingTable(
    () =>
      db.$queryRawUnsafe<PartnerRow[]>(
        `${SELECT} WHERE p.status = 'active' AND (p.checked_month IS NULL OR p.checked_month < $1)`,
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
      warnedMonth: partner.warnedMonth,
      paused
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

import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import { getActivePartnerBySlug, type PartnerAccount } from "@/lib/partner-account";
import { partnerApiAccessState, partnerApiCanSendReleases, partnerApiPlatformOpen, type PartnerApiAccessState } from "@/lib/partner-api-plans";
import { readPartnerApiSubscription } from "@/lib/partner-api-subscription";
import { buildTemplateContract, CONTRACT_TEMPLATE_TITLE } from "@/lib/partner-platform-contract";
import { isPlatformMediaPath } from "@/lib/partner-platform-media";

/**
 * The partner platform: our cabinet under the partner's brand for the partner's own artists.
 * Settings (contract, prices, cashier, look, webhook) live in platform_settings
 * `partner_platform:<partnerId>`; artists in icecream.partner_platform_members.
 * Works only while the partner's API subscription is paid (or in its grace days).
 */
type Db = PrismaClient | Prisma.TransactionClient;

export class PartnerPlatformError extends Error {}

const SETTINGS_PREFIX = "partner_platform:";
const settingsKey = (partnerId: string) => `${SETTINGS_PREFIX}${partnerId}`;

export type PartnerPayoutPeriod = "quarter" | "half" | "year";

/** The main terms, shown to the artist as a short card above the full text. */
export interface PartnerContractTerms {
  /** The artist's share of the label's income from his releases, %. */
  artistShare: number;
  termYears: number;
  payoutPeriod: PartnerPayoutPeriod;
}

/** Our template: the partner fills the blanks, the text is built by us. */
export interface PartnerContractTemplate {
  companyName: string;
  companyDetails: string;
  city: string;
}

export type PartnerContractReviewStatus = "pending" | "approved" | "rejected";

export interface PartnerPlatformContract {
  title: string;
  /** The full text (template: built by us; text: pasted; file: may be empty, the file is the document). */
  text: string;
  source: "template" | "text" | "file";
  terms: PartnerContractTerms;
  template: PartnerContractTemplate | null;
  file: { url: string; name: string } | null;
  /** Changes on every edit: artists who signed an older version sign again. */
  version: string;
  updatedAt: string;
  /** We check every contract before artists can sign it; a new version is checked again. */
  review: { status: PartnerContractReviewStatus; note: string | null; at: string | null };
}

export interface PartnerPlatformPrices {
  single: number;
  ep: number;
  album: number;
}

export type PartnerCashierProvider = "yookassa" | "tbank" | "robokassa" | "manual";

export interface PartnerPlatformCashier {
  provider: PartnerCashierProvider;
  /** yookassa: shopId; tbank: TerminalKey; robokassa: MerchantLogin; manual: empty. */
  shopId: string;
  /** Sealed secret (yookassa secret key, tbank password, robokassa password #1); never sent to the browser. */
  secretSealed: string;
  /** robokassa password #2 (checks its notifications), sealed. */
  secret2Sealed: string | null;
  /** manual: what the artist sees — card, requisites or a payment link of the partner. */
  instructions: string | null;
  connectedAt: string;
}

export type PartnerPlatformTheme = "night" | "light" | "neon" | "minimal" | "sunset";

export interface PartnerPlatformLook {
  theme: PartnerPlatformTheme;
  loginTitle: string | null;
  loginText: string | null;
  /** Uploaded files (our media path) or https links. */
  backgroundUrl: string | null;
  backgroundVideoUrl: string | null;
  /** Greeting on the artist's home page. */
  welcomeText: string | null;
}

export interface PartnerPlatformMail {
  /** Reply-To of every letter to the label's artists. */
  replyTo: string | null;
  /** The label's own mail server: letters come from his address. Without it they come from ours under his name. */
  smtp: { host: string; port: number; secure: boolean; user: string; passSealed: string; fromEmail: string } | null;
}

export interface PartnerPlatformDomain {
  host: string;
  /** requested: waiting for the partner's DNS record; active: DNS, proxy and certificate are ready. */
  status: "requested" | "active";
  requestedAt: string;
  /** The last automatic check and what it found (shown to the partner). */
  checkedAt: string | null;
  checkError: string | null;
}

export interface PartnerPlatformWebhook {
  url: string;
  secretSealed: string;
  createdAt: string;
}

export interface PartnerPlatformSettings {
  /** The latest version the partner saved (may be waiting for our check). */
  contract: PartnerPlatformContract | null;
  /** The version in force: the last one we approved. Artists sign this one. */
  liveContract: PartnerPlatformContract | null;
  prices: PartnerPlatformPrices;
  cashier: PartnerPlatformCashier | null;
  look: PartnerPlatformLook;
  domain: PartnerPlatformDomain | null;
  webhook: PartnerPlatformWebhook | null;
  mail: PartnerPlatformMail;
}

export const PLATFORM_THEMES: readonly PartnerPlatformTheme[] = ["night", "light", "neon", "minimal", "sunset"];
export const EMPTY_LOOK: PartnerPlatformLook = { theme: "night", loginTitle: null, loginText: null, backgroundUrl: null, backgroundVideoUrl: null, welcomeText: null };
export const EMPTY_MAIL: PartnerPlatformMail = { replyTo: null, smtp: null };
export const DEFAULT_TERMS: PartnerContractTerms = { artistShare: 70, termYears: 3, payoutPeriod: "quarter" };
export const DEFAULT_PRICES: PartnerPlatformPrices = { single: 0, ep: 0, album: 0 };
export const MAX_RELEASE_PRICE_RUB = 100_000;

const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);
const price = (value: unknown): number => {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.min(Math.round(number), MAX_RELEASE_PRICE_RUB) : 0;
};

const rec = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

function parseTerms(value: unknown): PartnerContractTerms {
  const row = rec(value) ?? {};
  const share = Number(row.artistShare);
  const years = Number(row.termYears);
  return {
    artistShare: Number.isFinite(share) && share >= 1 && share <= 100 ? Math.round(share) : DEFAULT_TERMS.artistShare,
    termYears: Number.isFinite(years) && years >= 1 && years <= 10 ? Math.round(years) : DEFAULT_TERMS.termYears,
    payoutPeriod: row.payoutPeriod === "half" || row.payoutPeriod === "year" ? row.payoutPeriod : "quarter"
  };
}

function parseContract(value: unknown): PartnerPlatformContract | null {
  const contract = rec(value);
  if (!contract || !str(contract.version)) return null;
  const source = contract.source === "template" || contract.source === "file" ? contract.source : "text";
  const file = rec(contract.file);
  const template = rec(contract.template);
  const review = rec(contract.review);
  const parsed: PartnerPlatformContract = {
    title: str(contract.title) ?? "Договор",
    text: typeof contract.text === "string" ? contract.text : "",
    source,
    terms: parseTerms(contract.terms),
    template:
      template && str(template.companyName)
        ? { companyName: template.companyName as string, companyDetails: str(template.companyDetails) ?? "", city: str(template.city) ?? "" }
        : null,
    file: file && str(file.url) ? { url: file.url as string, name: str(file.name) ?? "Договор.pdf" } : null,
    version: contract.version as string,
    updatedAt: str(contract.updatedAt) ?? new Date(0).toISOString(),
    review: {
      status: review?.status === "approved" || review?.status === "rejected" ? review.status : "pending",
      note: str(review?.note),
      at: str(review?.at)
    }
  };
  if (source === "file" ? !parsed.file : !parsed.text.trim()) return null;
  return parsed;
}

function parseCashier(value: unknown): PartnerPlatformCashier | null {
  const cashier = rec(value);
  if (!cashier) return null;
  const provider: PartnerCashierProvider | null =
    cashier.provider === "tbank" || cashier.provider === "robokassa" || cashier.provider === "manual" ? cashier.provider
    : cashier.provider === "yookassa" || cashier.provider === undefined ? "yookassa" : null;
  if (!provider) return null;
  if (provider === "manual") {
    if (!str(cashier.instructions)) return null;
  } else if (!str(cashier.shopId) || !str(cashier.secretSealed) || (provider === "robokassa" && !str(cashier.secret2Sealed))) {
    return null;
  }
  return {
    provider,
    shopId: str(cashier.shopId) ?? "",
    secretSealed: str(cashier.secretSealed) ?? "",
    secret2Sealed: str(cashier.secret2Sealed),
    instructions: str(cashier.instructions),
    connectedAt: str(cashier.connectedAt) ?? new Date(0).toISOString()
  };
}

function parseMail(value: unknown): PartnerPlatformMail {
  const mail = rec(value) ?? {};
  const smtp = rec(mail.smtp);
  const port = Number(smtp?.port);
  return {
    replyTo: str(mail.replyTo),
    smtp:
      smtp && str(smtp.host) && str(smtp.user) && str(smtp.passSealed) && str(smtp.fromEmail) && Number.isInteger(port) && port > 0
        ? { host: smtp.host as string, port, secure: smtp.secure === true, user: smtp.user as string, passSealed: smtp.passSealed as string, fromEmail: smtp.fromEmail as string }
        : null
  };
}

export function parsePartnerPlatformSettings(value: unknown): PartnerPlatformSettings {
  const row = rec(value) ?? {};
  const prices = rec(row.prices) ?? {};
  const look = rec(row.look) ?? {};
  const domain = rec(row.domain);
  const webhook = rec(row.webhook);
  const contract = parseContract(row.contract);
  const live = parseContract(row.liveContract);
  return {
    contract,
    liveContract: live ?? (contract?.review.status === "approved" ? contract : null),
    prices: { single: price(prices.single), ep: price(prices.ep), album: price(prices.album) },
    cashier: parseCashier(row.cashier),
    look: {
      theme: (PLATFORM_THEMES as readonly unknown[]).includes(look.theme) ? (look.theme as PartnerPlatformTheme) : "night",
      loginTitle: str(look.loginTitle),
      loginText: str(look.loginText),
      backgroundUrl: str(look.backgroundUrl),
      backgroundVideoUrl: str(look.backgroundVideoUrl),
      welcomeText: str(look.welcomeText)
    },
    domain:
      domain && str(domain.host) && (domain.status === "requested" || domain.status === "active")
        ? {
            host: domain.host as string,
            status: domain.status,
            requestedAt: str(domain.requestedAt) ?? new Date(0).toISOString(),
            checkedAt: str(domain.checkedAt),
            checkError: str(domain.checkError)
          }
        : null,
    webhook:
      webhook && str(webhook.url) && str(webhook.secretSealed)
        ? { url: webhook.url as string, secretSealed: webhook.secretSealed as string, createdAt: str(webhook.createdAt) ?? new Date(0).toISOString() }
        : null,
    mail: parseMail(row.mail)
  };
}

export async function readPartnerPlatformSettings(db: Db, partnerId: string): Promise<PartnerPlatformSettings> {
  const row = await db.platform_settings.findUnique({ where: { key: settingsKey(partnerId) }, select: { value_json: true } });
  return parsePartnerPlatformSettings(row?.value_json);
}

export async function updatePartnerPlatformSettings(
  prisma: PrismaClient,
  partnerId: string,
  userId: string | null,
  change: (current: PartnerPlatformSettings) => PartnerPlatformSettings
): Promise<PartnerPlatformSettings> {
  return prisma.$transaction(async (tx) => {
    const key = settingsKey(partnerId);
    await tx.platform_settings.upsert({
      where: { key },
      create: { id: randomUUID(), key, value_json: {} as Prisma.InputJsonValue, updated_by_id: userId },
      update: {}
    });
    await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${key} FOR UPDATE`;
    const next = change(await readPartnerPlatformSettings(tx, partnerId));
    await tx.platform_settings.update({ where: { key }, data: { value_json: next as unknown as Prisma.InputJsonValue, updated_by_id: userId } });
    return next;
  });
}

// ---------- secrets ----------

function sealKey(): Buffer {
  const raw = process.env.PARTNER_PLATFORM_KEY?.trim() || process.env.PARTNER_CONNECT_KEY?.trim() || "";
  const bytes = Buffer.from(raw, "base64");
  if (bytes.length !== 32) throw new PartnerPlatformError("На сервере не настроено шифрование ключей. Напишите в поддержку.");
  return bytes;
}

/** AES-256-GCM, bound to the partner: a sealed value copied to another partner does not open. */
export function sealPartnerSecret(partnerId: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealKey(), iv);
  cipher.setAAD(Buffer.from(partnerId));
  const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function unsealPartnerSecret(partnerId: string, sealed: string): string {
  const data = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", sealKey(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(partnerId));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}

export function contractVersionOf(text: string, now: Date = new Date()): string {
  return `${now.toISOString().slice(0, 10)}-${createHash("sha256").update(text).digest("hex").slice(0, 8)}`;
}

// ---------- access ----------

export interface PartnerPlatformAccess {
  state: PartnerApiAccessState;
  /** Artists may sign up and send releases to the label (paid, or the free week). */
  open: boolean;
  /** The label may send releases on to us for delivery (paid only). */
  canDeliver: boolean;
}

export async function readPartnerPlatformAccess(db: Db, partnerId: string, now: Date = new Date()): Promise<PartnerPlatformAccess> {
  const state = partnerApiAccessState(await readPartnerApiSubscription(db, partnerId), now);
  return { state, open: partnerApiPlatformOpen(state), canDeliver: partnerApiCanSendReleases(state) };
}

/** The partner behind a host whose platform is open for artists, or null. */
export async function getOpenPartnerPlatformBySlug(db: Db, slug: string): Promise<PartnerAccount | null> {
  const partner = await getActivePartnerBySlug(db, slug);
  if (!partner) return null;
  const [access, settings] = await Promise.all([readPartnerPlatformAccess(db, partner.id), readPartnerPlatformSettings(db, partner.id)]);
  return access.open && settings.liveContract ? partner : null;
}

/** The contract artists sign: the last version we approved (a newer one may be under our check). */
export function signableContract(settings: PartnerPlatformSettings): PartnerPlatformContract | null {
  return settings.liveContract;
}

// ---------- members ----------

export interface PartnerPlatformMember {
  userId: string;
  partnerId: string;
  contractVersion: string | null;
  contractSignedAt: string | null;
  signedName: string | null;
  createdAt: string;
}

type MemberRow = {
  user_id: string;
  partner_id: string;
  contract_version: string | null;
  contract_signed_at: Date | null;
  signed_name: string | null;
  created_at: Date;
};

function isMembersTableMissing(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes("partner_platform_members") && (message.includes("42P01") || /does not exist/iu.test(message));
}

const mapMember = (row: MemberRow): PartnerPlatformMember => ({
  userId: String(row.user_id),
  partnerId: String(row.partner_id),
  contractVersion: row.contract_version,
  contractSignedAt: row.contract_signed_at ? row.contract_signed_at.toISOString() : null,
  signedName: row.signed_name,
  createdAt: row.created_at.toISOString()
});

/** The partner platform an artist belongs to, or null for everyone else (the table may not exist yet). */
export async function getPartnerPlatformMember(db: Db, userId: string): Promise<PartnerPlatformMember | null> {
  try {
    const rows = await db.$queryRawUnsafe<MemberRow[]>(
      `SELECT user_id::text AS user_id, partner_id::text AS partner_id, contract_version, contract_signed_at, signed_name, created_at
         FROM icecream.partner_platform_members WHERE user_id = $1::uuid LIMIT 1`,
      userId
    );
    return rows[0] ? mapMember(rows[0]) : null;
  } catch (error) {
    if (isMembersTableMissing(error)) return null;
    throw error;
  }
}

export async function addPartnerPlatformMember(db: Db, params: { userId: string; partnerId: string }): Promise<void> {
  await db.$executeRawUnsafe(
    `INSERT INTO icecream.partner_platform_members (user_id, partner_id) VALUES ($1::uuid, $2::uuid) ON CONFLICT (user_id) DO NOTHING`,
    params.userId,
    params.partnerId
  );
}

/** The member signed the contract version that is current now. */
export function memberSignedCurrentContract(member: PartnerPlatformMember, settings: PartnerPlatformSettings): boolean {
  const contract = signableContract(settings);
  return Boolean(contract && member.contractSignedAt && member.contractVersion === contract.version);
}

export async function signPartnerPlatformContract(
  prisma: PrismaClient,
  params: { userId: string; signedName: unknown; agree: unknown; ip: string | null }
): Promise<PartnerPlatformMember> {
  const member = await getPartnerPlatformMember(prisma, params.userId);
  if (!member) throw new PartnerPlatformError("Вы не зарегистрированы на платформе лейбла.");
  const settings = await readPartnerPlatformSettings(prisma, member.partnerId);
  if (!signableContract(settings)) throw new PartnerPlatformError("Лейбл ещё обновляет договор. Попробуйте позже.");
  const name = typeof params.signedName === "string" ? params.signedName.replace(/\s+/gu, " ").trim().slice(0, 160) : "";
  if (name.split(" ").filter(Boolean).length < 2) throw new PartnerPlatformError("Впишите фамилию и имя полностью — это ваша подпись.");
  if (params.agree !== true) throw new PartnerPlatformError("Подтвердите, что прочитали договор и согласны с ним.");
  await prisma.$executeRawUnsafe(
    `UPDATE icecream.partner_platform_members
        SET contract_version = $2, contract_signed_at = now(), signed_name = $3, signed_ip = $4
      WHERE user_id = $1::uuid`,
    params.userId,
    settings.liveContract!.version,
    name,
    params.ip?.slice(0, 64) ?? null
  );
  return { ...member, contractVersion: settings.liveContract!.version, contractSignedAt: new Date().toISOString(), signedName: name };
}

export interface PartnerPlatformArtist extends PartnerPlatformMember {
  name: string;
  email: string;
  releases: number;
}

export async function listPartnerPlatformArtists(db: Db, partnerId: string): Promise<PartnerPlatformArtist[]> {
  try {
    const rows = await db.$queryRawUnsafe<Array<MemberRow & { name: string | null; email: string; releases: bigint | number }>>(
      `SELECT m.user_id::text AS user_id, m.partner_id::text AS partner_id, m.contract_version, m.contract_signed_at, m.signed_name, m.created_at,
              u.name, u.email,
              (SELECT count(*) FROM icecream.release r
                WHERE r."userId" = m.user_id OR r.roles->'partnerPlatform'->>'artistUserId' = m.user_id::text) AS releases
         FROM icecream.partner_platform_members m JOIN icecream."user" u ON u.id = m.user_id
        WHERE m.partner_id = $1::uuid
        ORDER BY m.created_at DESC`,
      partnerId
    );
    return rows.map((row) => ({ ...mapMember(row), name: row.name ?? "", email: row.email, releases: Number(row.releases) }));
  } catch (error) {
    if (isMembersTableMissing(error)) return [];
    throw error;
  }
}

// ---------- the partner's own settings ----------

const MAX_CONTRACT_CHARS = 200_000;

function cleanLine(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const line = value.replace(/\s+/gu, " ").trim().slice(0, max);
  return line || null;
}

/** An https address (pictures and videos are shown on the partner's sign-in page). */
export function cleanHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:") throw new Error("not https");
    return url.toString().slice(0, 1000);
  } catch {
    throw new PartnerPlatformError("Ссылка должна начинаться с https://");
  }
}

function cleanTerms(value: unknown): PartnerContractTerms {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const share = Number(row.artistShare);
  const termYears = Number(row.termYears);
  if (!Number.isInteger(share) || share < 1 || share > 100) throw new PartnerPlatformError("Доля артиста — целое число от 1 до 100%.");
  if (!Number.isInteger(termYears) || termYears < 1 || termYears > 10) throw new PartnerPlatformError("Срок договора — от 1 до 10 лет.");
  const payoutPeriod = row.payoutPeriod === "half" || row.payoutPeriod === "year" ? row.payoutPeriod : "quarter";
  return { artistShare: share, termYears, payoutPeriod };
}

/**
 * The partner's contract with his artists: our template, his own text or his file. A new
 * version goes to our check first; artists sign only an approved version.
 */
export async function savePartnerPlatformContract(
  prisma: PrismaClient,
  params: {
    partnerId: string;
    userId: string;
    brandName: string;
    source: unknown;
    title?: unknown;
    text?: unknown;
    terms: unknown;
    template?: unknown;
    file?: unknown;
    now?: Date;
  }
): Promise<PartnerPlatformContract> {
  const now = params.now ?? new Date();
  const terms = cleanTerms(params.terms);
  const source = params.source === "file" || params.source === "text" ? params.source : "template";
  let title = cleanLine(params.title, 160) ?? CONTRACT_TEMPLATE_TITLE;
  let text = "";
  let template: PartnerContractTemplate | null = null;
  let file: { url: string; name: string } | null = null;
  if (source === "template") {
    const raw = params.template && typeof params.template === "object" ? (params.template as Record<string, unknown>) : {};
    const companyName = cleanLine(raw.companyName, 200);
    const companyDetails = typeof raw.companyDetails === "string" ? raw.companyDetails.replace(/\r\n/gu, "\n").trim().slice(0, 2000) : "";
    if (!companyName) throw new PartnerPlatformError("Впишите название компании или ИП — оно будет стороной договора.");
    if (companyDetails.length < 20) throw new PartnerPlatformError("Впишите реквизиты: ИНН, ОГРН(ИП), адрес, контакты.");
    template = { companyName, companyDetails, city: cleanLine(raw.city, 80) ?? "" };
    title = CONTRACT_TEMPLATE_TITLE;
    text = buildTemplateContract({ brandName: params.brandName, terms, template });
  } else if (source === "text") {
    text = typeof params.text === "string" ? params.text.replace(/\r\n/gu, "\n").trim() : "";
    if (text.length < 200) throw new PartnerPlatformError("Текст договора слишком короткий: вставьте договор целиком.");
    if (text.length > MAX_CONTRACT_CHARS) throw new PartnerPlatformError("Договор слишком длинный: до 200 000 символов.");
  } else {
    const raw = params.file && typeof params.file === "object" ? (params.file as Record<string, unknown>) : {};
    const url = typeof raw.url === "string" && isPlatformMediaPath(raw.url) ? raw.url : null;
    if (!url || !/\.pdf$/iu.test(url)) throw new PartnerPlatformError("Загрузите договор файлом PDF.");
    file = { url, name: cleanLine(raw.name, 160) ?? "Договор.pdf" };
  }
  const next = await updatePartnerPlatformSettings(prisma, params.partnerId, params.userId, (current) => {
    const same =
      current.contract &&
      current.contract.source === source &&
      current.contract.title === title &&
      current.contract.text === text &&
      current.contract.file?.url === file?.url &&
      JSON.stringify(current.contract.terms) === JSON.stringify(terms);
    if (same) return current;
    return {
      ...current,
      contract: {
        title,
        text,
        source,
        terms,
        template,
        file,
        version: contractVersionOf(`${source}\n${title}\n${text}\n${file?.url ?? ""}\n${JSON.stringify(terms)}`, now),
        updatedAt: now.toISOString(),
        review: { status: "pending", note: null, at: null }
      }
    };
  });
  return next.contract!;
}

/** Admin: approve the contract (artists can sign it now) or send it back with a note. */
export async function reviewPartnerPlatformContract(
  prisma: PrismaClient,
  params: { partnerId: string; adminId: string; version: unknown; approve: boolean; note: unknown; now?: Date }
): Promise<PartnerPlatformContract> {
  const note = cleanLine(params.note, 1000);
  if (!params.approve && !note) throw new PartnerPlatformError("Напишите партнёру, что поправить в договоре.");
  const next = await updatePartnerPlatformSettings(prisma, params.partnerId, params.adminId, (current) => {
    if (!current.contract) throw new PartnerPlatformError("У партнёра нет договора.");
    if (current.contract.version !== params.version) throw new PartnerPlatformError("Партнёр уже изменил договор — обновите страницу.");
    const reviewed: PartnerPlatformContract = {
      ...current.contract,
      review: { status: params.approve ? "approved" : "rejected", note: params.approve ? null : note, at: (params.now ?? new Date()).toISOString() }
    };
    return { ...current, contract: reviewed, liveContract: params.approve ? reviewed : current.liveContract };
  });
  return next.contract!;
}

/** Contracts waiting for our check, across partners. */
export async function listPartnerContractsForReview(db: Db): Promise<Array<{ partnerId: string; contract: PartnerPlatformContract }>> {
  const rows = await db.platform_settings.findMany({ where: { key: { startsWith: SETTINGS_PREFIX } }, select: { key: true, value_json: true } });
  return rows.flatMap((row) => {
    const contract = parsePartnerPlatformSettings(row.value_json).contract;
    return contract ? [{ partnerId: row.key.slice(SETTINGS_PREFIX.length), contract }] : [];
  });
}

export async function savePartnerPlatformPrices(
  prisma: PrismaClient,
  params: { partnerId: string; userId: string; prices: unknown }
): Promise<PartnerPlatformPrices> {
  const raw = params.prices && typeof params.prices === "object" ? (params.prices as Record<string, unknown>) : {};
  const check = (value: unknown): number => {
    const number = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(number) || number < 0 || number > MAX_RELEASE_PRICE_RUB || !Number.isInteger(number)) {
      throw new PartnerPlatformError("Цена — целое число рублей от 0 до 100 000.");
    }
    return number;
  };
  const prices = { single: check(raw.single), ep: check(raw.ep), album: check(raw.album) };
  const next = await updatePartnerPlatformSettings(prisma, params.partnerId, params.userId, (current) => {
    if ((prices.single || prices.ep || prices.album) && !current.cashier) {
      throw new PartnerPlatformError("Сначала подключите кассу — без неё артисты не смогут оплатить.");
    }
    return { ...current, prices };
  });
  return next.prices;
}

/** A file the partner uploaded to us (pictures, videos, contract PDF) or an https link. */
export function cleanMediaUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  if (isPlatformMediaPath(value.trim())) return value.trim();
  return cleanHttpsUrl(value);
}

export async function savePartnerPlatformLook(
  prisma: PrismaClient,
  params: { partnerId: string; userId: string; look: unknown }
): Promise<PartnerPlatformLook> {
  const raw = params.look && typeof params.look === "object" ? (params.look as Record<string, unknown>) : {};
  const look: PartnerPlatformLook = {
    theme: (PLATFORM_THEMES as readonly unknown[]).includes(raw.theme) ? (raw.theme as PartnerPlatformTheme) : "night",
    loginTitle: cleanLine(raw.loginTitle, 60),
    loginText: cleanLine(raw.loginText, 200),
    backgroundUrl: cleanMediaUrl(raw.backgroundUrl),
    backgroundVideoUrl: cleanMediaUrl(raw.backgroundVideoUrl),
    welcomeText: cleanLine(raw.welcomeText, 300)
  };
  if (look.backgroundVideoUrl && !/\.(mp4|webm)(\?|$)/iu.test(look.backgroundVideoUrl)) {
    throw new PartnerPlatformError("Видео — файл .mp4 или .webm.");
  }
  const next = await updatePartnerPlatformSettings(prisma, params.partnerId, params.userId, (current) => ({ ...current, look }));
  return next.look;
}

/** Reply-To and, optionally, the label's own mail server (password sealed). Empty password keeps the saved one. */
export async function savePartnerPlatformMail(
  prisma: PrismaClient,
  params: { partnerId: string; userId: string; mail: unknown }
): Promise<PartnerPlatformMail> {
  const raw = params.mail && typeof params.mail === "object" ? (params.mail as Record<string, unknown>) : {};
  const email = (value: unknown, field: string): string | null => {
    const line = cleanLine(value, 200)?.toLowerCase() ?? null;
    if (line && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/iu.test(line)) throw new PartnerPlatformError(`${field}: проверьте адрес почты.`);
    return line;
  };
  const replyTo = email(raw.replyTo, "Почта для ответов");
  const smtpRaw = raw.smtp && typeof raw.smtp === "object" ? (raw.smtp as Record<string, unknown>) : null;
  const next = await updatePartnerPlatformSettings(prisma, params.partnerId, params.userId, (current) => {
    let smtp: PartnerPlatformMail["smtp"] = null;
    if (smtpRaw) {
      const host = cleanLine(smtpRaw.host, 200)?.toLowerCase() ?? "";
      const port = Number(smtpRaw.port);
      const user = cleanLine(smtpRaw.user, 200) ?? "";
      const fromEmail = email(smtpRaw.fromEmail, "Адрес отправителя") ?? "";
      const password = typeof smtpRaw.password === "string" ? smtpRaw.password.trim() : "";
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/u.test(host)) throw new PartnerPlatformError("Сервер почты — например smtp.yandex.ru.");
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new PartnerPlatformError("Порт — обычно 465 или 587.");
      if (!user || !fromEmail) throw new PartnerPlatformError("Впишите логин и адрес отправителя.");
      const passSealed = password ? sealPartnerSecret(params.partnerId, password) : current.mail.smtp?.passSealed;
      if (!passSealed) throw new PartnerPlatformError("Впишите пароль почты (для Яндекса и Mail.ru — пароль приложения).");
      smtp = { host, port, secure: smtpRaw.secure === true || port === 465, user, passSealed, fromEmail };
    }
    return { ...current, mail: { replyTo, smtp } };
  });
  return next.mail;
}

/** music.label.ru, not the bare label.ru and not our own domain. */
export function cleanPartnerDomain(value: unknown): string {
  const host = typeof value === "string" ? value.trim().toLowerCase().replace(/^https?:\/\//u, "").replace(/\/.*$/u, "") : "";
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,24}$/u.test(host)) {
    throw new PartnerPlatformError("Укажите поддомен вашего сайта, например music.vashlabel.ru.");
  }
  if (host.endsWith("icecreammusic.net") || host.endsWith("icecreammusic.ru")) throw new PartnerPlatformError("Это наш домен — укажите свой.");
  return host;
}

/** The partner names his own domain; the check (partner-domain-connect) switches it on by itself. */
export async function requestPartnerPlatformDomain(
  prisma: PrismaClient,
  params: { partnerId: string; userId: string; host: unknown; now?: Date }
): Promise<PartnerPlatformDomain | null> {
  const host = params.host === null || params.host === "" ? null : cleanPartnerDomain(params.host);
  const next = await updatePartnerPlatformSettings(prisma, params.partnerId, params.userId, (current) => ({
    ...current,
    domain: host
      ? current.domain?.host === host
        ? current.domain
        : { host, status: "requested", requestedAt: (params.now ?? new Date()).toISOString(), checkedAt: null, checkError: null }
      : null
  }));
  return next.domain;
}

/** Admin, when the automatic set-up is not configured: the proxy and certificate are ready. */
export async function activatePartnerPlatformDomain(prisma: PrismaClient, params: { partnerId: string; adminId: string }): Promise<void> {
  await updatePartnerPlatformSettings(prisma, params.partnerId, params.adminId, (current) => {
    if (!current.domain) throw new PartnerPlatformError("Партнёр не просил домен.");
    return { ...current, domain: { ...current.domain, status: "active" } };
  });
}

/** Admin list of domain requests across partners. */
export async function listPartnerDomainRequests(db: Db): Promise<Array<{ partnerId: string; domain: PartnerPlatformDomain }>> {
  const rows = await db.platform_settings.findMany({ where: { key: { startsWith: SETTINGS_PREFIX } }, select: { key: true, value_json: true } });
  return rows.flatMap((row) => {
    const domain = parsePartnerPlatformSettings(row.value_json).domain;
    return domain ? [{ partnerId: row.key.slice(SETTINGS_PREFIX.length), domain }] : [];
  });
}

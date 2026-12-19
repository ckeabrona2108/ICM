import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Prisma } from "@prisma/client";

import { canReceiveAccountEmail, sendAccountEmail } from "@/lib/account-security";
import {
  BEAT_FILE_EXTENSIONS,
  COMPLAINT_AFTER_HOURS,
  DOWNLOAD_DAYS,
  DOWNLOADS_PER_FILE,
  licenseFiles,
  type BeatComplaint,
  type BeatFileInfo,
  type BeatFileKind,
  type BeatRow,
  type BeatSaleView,
  type BeatStoreSettings,
  MAX_BEATS,
  beatSettingsKey
} from "@/lib/beat-store-shared";
import { queueMessage } from "@/lib/connect/outbox";
import { sendPartnerNotification } from "@/lib/partner-notifications";
import {
  MAX_BEAT_FILE_BYTES,
  createBeatUpload,
  finalizeBeatUpload,
  removeBeatFile,
  signBeatDownload
} from "@/lib/partner-project-storage";
import { requestContactIds } from "@/lib/partner-requests";
import { ShowcaseError } from "@/lib/partner-showcase";
import { parseShowcasePhotoPath } from "@/lib/partner-showcase-photo";
import { portfolioSchema, type BeatDeliveryKind, type BeatInput, type License, type Portfolio, type Profile } from "@/lib/partner-showcase-schema";
import { prisma } from "@/lib/prisma";
import { absoluteSiteUrl } from "@/lib/site-metadata";
import { sendTelegramMessage } from "@/lib/telegram-notifier";

export * from "@/lib/beat-store-shared";

/**
 * The partner's mini beat store. Files live in the private bucket; money goes straight to the partner.
 * Records sit in platform_settings, so no new table is needed:
 * - `beat_files:<beatId>` — the files of a beat and whether its full rights are sold;
 * - `beat_sale:<requestId>` — a request to buy a beat: licence, delivery, downloads and a complaint.
 */
type StoredFile = BeatFileInfo & { key: string; uploadedAt: string };
type BeatFiles = { partnerId: string; files: Partial<Record<BeatFileKind, StoredFile>>; soldOut?: { at: string; requestId: string } };
type BeatSale = {
  requestId: string;
  partnerId: string;
  beatId: string;
  beatTitle: string;
  coverUrl: string;
  license: License;
  licensor: string;
  partnerName: string;
  number: string;
  nonce: string;
  status: "pending" | "delivered";
  createdAt: string;
  deliveredAt?: string;
  deliveredBy?: "partner" | "admin";
  expiresAt?: string;
  downloads: Partial<Record<BeatDeliveryKind, number>>;
  complaint?: BeatComplaint;
};

const filesKey = (beatId: string) => `beat_files:${beatId}`;
const saleKey = (requestId: string) => `beat_sale:${requestId}`;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const DAY_MS = 24 * 60 * 60_000;

async function readSetting<T>(key: string, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<T | null> {
  const row = await db.platform_settings.findUnique({ where: { key }, select: { value_json: true } });
  return (row?.value_json as T | undefined) ?? null;
}

async function writeSetting(key: string, value: unknown, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const value_json = value as Prisma.InputJsonValue;
  await db.platform_settings.upsert({ where: { key }, update: { value_json }, create: { key, value_json } });
}

/* ───────── Storage: the private bucket, or a folder in the disposable test environment ───────── */

const localRoot = (() => {
  const root = process.env.E2E_STORAGE_ROOT;
  const database = process.env.SOCIAL_TEST_DATABASE_URL;
  if (
    process.env.E2E_DISPOSABLE_STORAGE !== "1" || process.env.E2E_DISPOSABLE_DATABASE !== "1" ||
    !root || !path.isAbsolute(root) || path.basename(root) !== "storage-e2e" ||
    !database || database !== process.env.DATABASE_URL
  ) return null;
  const address = new URL(database);
  return ["127.0.0.1", "localhost"].includes(address.hostname) && address.pathname.startsWith("/icm_social_test_")
    ? path.join(root, "beats") : null;
})();

function localPath(key: string) {
  if (!localRoot || !/^beat-(staging|files)\/[a-f0-9-]{36}\/[a-f0-9-]{36,73}\.(mp3|wav|zip)$/u.test(key)) {
    throw new ShowcaseError(404, "Файл не найден.");
  }
  return path.join(localRoot, key);
}

/** Only in the disposable test environment: the browser sends the file to our route instead of the bucket. */
export async function saveLocalBeatUpload(key: string, body: Uint8Array) {
  const file = localPath(key);
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, body);
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function readLocalBeatFile(key: string) {
  return readFile(localPath(key)).catch(() => null);
}

const signatures: Record<"mp3" | "wav" | "zip", (bytes: Uint8Array) => boolean> = {
  mp3: (b) => (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  wav: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x41,
  zip: (b) => b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05)
};

/* ───────── Beat files ───────── */

async function ownBeat(partnerId: string, beatId: string): Promise<Portfolio & { id: string }> {
  if (!UUID.test(beatId)) throw new ShowcaseError(404, "Работа не найдена.");
  const row = await prisma.partner_showcase_portfolio.findFirst({ where: { id: beatId, partner_id: partnerId } });
  if (!row) throw new ShowcaseError(404, "Работа не найдена.");
  return { ...(row.content as unknown as Portfolio), id: row.id };
}

export async function readBeatFiles(beatIds: string[]) {
  const map = new Map<string, BeatFiles>();
  if (!beatIds.length) return map;
  const rows = await prisma.platform_settings.findMany({
    where: { key: { in: beatIds.map(filesKey) } }, select: { key: true, value_json: true }
  });
  for (const row of rows) map.set(row.key.slice("beat_files:".length), row.value_json as unknown as BeatFiles);
  return map;
}

/** File names and sizes for the cabinet; never the storage keys. */
export async function listBeatFilesForPartner(partnerId: string, beatIds: string[]) {
  const records = await readBeatFiles(beatIds);
  const result: Record<string, { files: Partial<Record<BeatFileKind, BeatFileInfo>>; soldOut: boolean }> = {};
  for (const [beatId, record] of records) {
    if (record.partnerId !== partnerId) continue;
    const files: Partial<Record<BeatFileKind, BeatFileInfo>> = {};
    for (const [kind, file] of Object.entries(record.files) as [BeatFileKind, StoredFile][]) files[kind] = { name: file.name, size: file.size };
    result[beatId] = { files, soldOut: Boolean(record.soldOut) };
  }
  return result;
}

function checkFile(kind: BeatFileKind, fileName: string, sizeBytes: number) {
  const extension = BEAT_FILE_EXTENSIONS[kind];
  const name = fileName.normalize("NFC").trim();
  if (!name || name.length > 180 || /[\p{C}\\/]/u.test(name) || !name.toLowerCase().endsWith(`.${extension}`)) {
    throw new ShowcaseError(415, `Нужен файл .${extension.toUpperCase()}.`);
  }
  const limit = kind === "trackout" ? MAX_BEAT_FILE_BYTES : 200 * 1024 * 1024;
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > limit) {
    throw new ShowcaseError(413, `Файл больше ${limit / 1024 / 1024} МБ.`);
  }
  return { name, extension };
}

function uploadToken(key: string) {
  return createHmac("sha256", secret()).update(`beat-upload:${key}`).digest("base64url");
}

export async function startBeatUpload(partnerId: string, input: { beatId: string; kind: BeatFileKind; fileName: string; sizeBytes: number }) {
  await ownBeat(partnerId, input.beatId);
  const { extension } = checkFile(input.kind, input.fileName, input.sizeBytes);
  const fileId = randomUUID();
  if (localRoot) {
    const key = `beat-staging/${input.beatId}/${fileId}.${extension}`;
    return {
      fileId, method: "PUT" as const, headers: { "Content-Type": "application/octet-stream" },
      url: `/api/partner/beats/files?key=${encodeURIComponent(key)}&token=${uploadToken(key)}`
    };
  }
  const upload = await createBeatUpload({ beatId: input.beatId, fileId, extension, sizeBytes: input.sizeBytes });
  return { fileId, method: "PUT" as const, headers: upload.headers, url: upload.url };
}

export function checkLocalUploadToken(key: string, token: string) {
  const expected = Buffer.from(uploadToken(key));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export async function finishBeatUpload(partnerId: string, input: { beatId: string; kind: BeatFileKind; fileId: string; fileName: string; sizeBytes: number }) {
  await ownBeat(partnerId, input.beatId);
  if (!UUID.test(input.fileId)) throw new ShowcaseError(400, "Начните загрузку заново.");
  const { name, extension } = checkFile(input.kind, input.fileName, input.sizeBytes);
  let key: string;
  let size: number;
  if (localRoot) {
    const staged = `beat-staging/${input.beatId}/${input.fileId}.${extension}`;
    const body = await readLocalBeatFile(staged);
    if (!body || body.length !== input.sizeBytes || !signatures[extension](body)) {
      throw new ShowcaseError(415, "Содержимое файла не соответствует формату.");
    }
    key = `beat-files/${input.beatId}/${input.fileId}-${randomUUID()}.${extension}`;
    await saveLocalBeatUpload(key, body);
    await rm(localPath(staged), { force: true });
    size = (await stat(localPath(key))).size;
  } else {
    const done = await finalizeBeatUpload({ beatId: input.beatId, fileId: input.fileId, extension, sizeBytes: input.sizeBytes });
    key = done.key;
    size = done.sizeBytes;
  }
  const record = (await readSetting<BeatFiles>(filesKey(input.beatId))) ?? { partnerId, files: {} };
  if (record.partnerId !== partnerId) throw new ShowcaseError(404, "Работа не найдена.");
  const previous = record.files[input.kind];
  record.files[input.kind] = { key, name, size, uploadedAt: new Date().toISOString() };
  await writeSetting(filesKey(input.beatId), record);
  if (previous) await dropFile(input.beatId, previous.key);
  return { name, size };
}

async function dropFile(beatId: string, key: string) {
  try {
    if (localRoot) await rm(localPath(key), { force: true });
    else await removeBeatFile({ beatId, key });
  } catch {
    console.error("[beat-store] file removal failed", beatId);
  }
}

export async function removeBeatUpload(partnerId: string, beatId: string, kind: BeatFileKind) {
  await ownBeat(partnerId, beatId);
  const record = await readSetting<BeatFiles>(filesKey(beatId));
  const file = record?.partnerId === partnerId ? record.files[kind] : undefined;
  if (!record || !file) return;
  delete record.files[kind];
  await writeSetting(filesKey(beatId), record);
  await dropFile(beatId, file.key);
}

/** After the partner deletes a work: its files go too. Sales keep their record but can no longer be downloaded. */
export async function forgetBeat(partnerId: string, beatId: string) {
  const record = await readSetting<BeatFiles>(filesKey(beatId));
  if (!record || record.partnerId !== partnerId) return;
  for (const file of Object.values(record.files)) if (file) await dropFile(beatId, file.key);
  await prisma.platform_settings.deleteMany({ where: { key: filesKey(beatId) } });
}

/** Where a file of a beat is served: a signed link to the bucket, or the bytes in the test environment. */
async function fileResponse(beatId: string, file: StoredFile, downloadName: string, inline: boolean): Promise<Response> {
  if (localRoot) {
    const body = await readLocalBeatFile(file.key);
    if (!body) return new Response("Файл не найден.", { status: 404 });
    const extension = file.key.slice(file.key.lastIndexOf(".") + 1);
    const type = extension === "mp3" ? "audio/mpeg" : extension === "wav" ? "audio/wav" : "application/zip";
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": type, "Cache-Control": "private, no-store",
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(downloadName)}`
      }
    });
  }
  const signed = await signBeatDownload({ beatId, key: file.key, fileName: downloadName, inline });
  return Response.redirect(signed.url, 302);
}

/** The tagged preview: for everyone once the beat is on a published showcase, for its partner already in the draft. */
export async function beatPreviewResponse(beatId: string, viewerPartnerId?: string | null) {
  if (!UUID.test(beatId)) return new Response(null, { status: 404 });
  const record = await readSetting<BeatFiles>(filesKey(beatId));
  const preview = record?.files.preview;
  if (!record || !preview) return new Response(null, { status: 404 });
  if (viewerPartnerId && viewerPartnerId === record.partnerId) return fileResponse(beatId, preview, "preview.mp3", true);
  // Only a beat on sale on a published showcase plays for visitors: beats show without a new review.
  const [published] = await prisma.$queryRaw<{ found: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM icecream.partner_showcases s
      JOIN icecream.partner_accounts p ON p.id = s.partner_id AND p.status = 'active'
      JOIN icecream.partner_showcase_portfolio w ON w.partner_id = s.partner_id AND w.id = ${beatId}::uuid
      WHERE s.partner_id = ${record.partnerId}::uuid AND s.published IS NOT NULL AND s.review_status <> 'suspended'
        AND w.content->>'forSale' = 'true'
    ) AS found
  `;
  if (!published?.found) return new Response(null, { status: 404 });
  return fileResponse(beatId, preview, "preview.mp3", true);
}

/** For the public page: which beats play from a preview file and which are sold. */
export async function publicBeatState(beatIds: string[]) {
  const records = await readBeatFiles(beatIds);
  const state: Record<string, { preview: boolean; soldOut: boolean }> = {};
  for (const [beatId, record] of records) state[beatId] = { preview: Boolean(record.files.preview), soldOut: Boolean(record.soldOut) };
  return state;
}

/* ───────── Sales ───────── */

function secret() {
  const value = process.env.PARTNER_REQUEST_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
  if (!value) throw new ShowcaseError(503, "Магазин битов временно недоступен.");
  return value;
}

function signature(requestId: string, nonce: string) {
  return createHmac("sha256", secret()).update(`beat-order:${requestId}:${nonce}`).digest("base64url").slice(0, 32);
}

export function orderToken(sale: Pick<BeatSale, "requestId" | "nonce">) {
  return `${sale.requestId}.${signature(sale.requestId, sale.nonce)}`;
}

export function orderUrl(sale: Pick<BeatSale, "requestId" | "nonce">) {
  return absoluteSiteUrl(`/beats/order/${orderToken(sale)}`);
}

async function saleByToken(token: string) {
  const [requestId, given] = token.split(".");
  if (!requestId || !given || !UUID.test(requestId)) return null;
  const sale = await readSetting<BeatSale>(saleKey(requestId));
  if (!sale) return null;
  const expected = Buffer.from(signature(sale.requestId, sale.nonce));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? sale : null;
}

type Published = { profile: Profile; portfolio: Array<Portfolio & { id: string }> };

/** Checks the beat and licence a client picked against the published showcase, before the request is created. */
export async function resolveBeatOffer(partnerSlug: string, beatId: string, licenseIndex: number) {
  if (!UUID.test(beatId) || !Number.isInteger(licenseIndex) || licenseIndex < 0) throw new ShowcaseError(400, "Выберите бит и лицензию ещё раз.");
  const showcase = await prisma.partner_showcases.findFirst({
    where: { published_slug: partnerSlug, review_status: { not: "suspended" } }, select: { partner_id: true, published: true }
  });
  const published = showcase?.published as unknown as Published | null;
  const row = showcase ? await prisma.partner_showcase_portfolio.findFirst({
    where: { id: beatId, partner_id: showcase.partner_id }, select: { id: true, content: true }
  }) : null;
  const parsed = row ? portfolioSchema.safeParse(row.content) : null;
  const beat = parsed?.success && parsed.data.forSale ? { ...parsed.data, id: beatId } : null;
  const settings = showcase ? await readBeatSettings(showcase.partner_id) : null;
  const license = settings?.licenses[licenseIndex];
  if (!showcase || !published || !beat || !license || !settings) throw new ShowcaseError(404, "Этот бит больше не продаётся.");
  const files = await readSetting<BeatFiles>(filesKey(beatId));
  if (files?.soldOut) throw new ShowcaseError(409, "Полные права на этот бит уже проданы.");
  return { partnerId: showcase.partner_id, beat, license, profile: { ...published.profile, licensor: settings.licensor } };
}

export async function createBeatSale(requestId: string, offer: Awaited<ReturnType<typeof resolveBeatOffer>>) {
  const now = new Date();
  const sale: BeatSale = {
    requestId,
    partnerId: offer.partnerId,
    beatId: offer.beat.id,
    beatTitle: offer.beat.title,
    coverUrl: offer.beat.coverUrl || offer.profile.logoUrl || "",
    license: offer.license,
    licensor: offer.beat.author || offer.profile.licensor || "",
    partnerName: offer.profile.brandName,
    number: `ICM-${now.toISOString().slice(2, 10).replaceAll("-", "")}-${requestId.slice(0, 4).toUpperCase()}`,
    nonce: randomBytes(18).toString("base64url"),
    status: "pending",
    createdAt: now.toISOString(),
    downloads: {}
  };
  await writeSetting(saleKey(requestId), sale);
  return { orderUrl: orderUrl(sale) };
}

function view(sale: BeatSale): BeatSaleView {
  return {
    requestId: sale.requestId,
    number: sale.number,
    beatTitle: sale.beatTitle,
    license: {
      title: sale.license.title, amount: sale.license.amount,
      exclusive: Boolean(sale.license.exclusive), files: licenseFiles(sale.license)
    },
    status: sale.status,
    createdAt: sale.createdAt,
    deliveredAt: sale.deliveredAt ?? null,
    deliveredBy: sale.deliveredBy ?? null,
    expiresAt: sale.expiresAt ?? null,
    complaint: sale.complaint ?? null
  };
}

export async function beatSalesForRequests(requestIds: string[]) {
  const map = new Map<string, BeatSaleView & { orderUrl: string }>();
  if (!requestIds.length) return map;
  const rows = await prisma.platform_settings.findMany({ where: { key: { in: requestIds.map(saleKey) } }, select: { value_json: true } });
  for (const row of rows) {
    const sale = row.value_json as unknown as BeatSale;
    map.set(sale.requestId, { ...view(sale), orderUrl: orderUrl(sale) });
  }
  return map;
}

async function requestRow(requestId: string) {
  return prisma.partner_requests.findUnique({
    where: { id: requestId },
    select: { id: true, partner_id: true, confirmed_at: true, client_email: true, client_name: true, created_at: true, status: true }
  });
}

export type DeliveryResult = { orderUrl: string; notified: "chat" | "email" | "none" };

/** The partner (or, after a complaint, the admin) confirms payment: the buyer gets the files and the licence. */
export async function deliverBeatSale(requestId: string, actor: { partnerId: string } | { adminId: string }): Promise<DeliveryResult> {
  if (!UUID.test(requestId)) throw new ShowcaseError(404, "Заявка не найдена.");
  const sale = await readSetting<BeatSale>(saleKey(requestId));
  if (!sale || ("partnerId" in actor && sale.partnerId !== actor.partnerId)) throw new ShowcaseError(404, "Заявка не найдена.");
  const request = await requestRow(requestId);
  if (!request?.confirmed_at) throw new ShowcaseError(409, "Клиент ещё не подтвердил заявку.");
  const files = await readSetting<BeatFiles>(filesKey(sale.beatId));
  const kinds = licenseFiles(sale.license).filter((kind) => files?.files[kind]);
  if (!kinds.length) throw new ShowcaseError(409, "Загрузите файлы бита для этой лицензии: MP3, WAV или трек-аут.");
  // Licences bought before the full rights sold stay deliverable; a second full-rights sale does not.
  if (sale.license.exclusive && files?.soldOut && files.soldOut.requestId !== requestId) throw new ShowcaseError(409, "Полные права на этот бит уже выданы другому покупателю.");

  const now = new Date();
  const admin = "adminId" in actor;
  sale.status = "delivered";
  sale.deliveredAt = sale.deliveredAt ?? now.toISOString();
  sale.deliveredBy = admin ? "admin" : "partner";
  sale.expiresAt = new Date(now.getTime() + DOWNLOAD_DAYS * DAY_MS).toISOString();
  sale.downloads = {};
  if (sale.complaint?.status === "open") sale.complaint = { ...sale.complaint, status: "resolved", resolvedAt: now.toISOString() };
  await writeSetting(saleKey(requestId), sale);
  if (sale.license.exclusive && files && !files.soldOut) {
    files.soldOut = { at: now.toISOString(), requestId };
    await writeSetting(filesKey(sale.beatId), files);
  }

  const link = orderUrl(sale);
  const text = `Бит «${sale.beatTitle}» — ${sale.license.title}. Файлы и PDF-лицензия готовы: скачайте их за ${DOWNLOAD_DAYS} дней.`;
  let notified: DeliveryResult["notified"] = "none";
  const contactId = (await requestContactIds(prisma, sale.partnerId, [requestId])).get(requestId);
  if (contactId) {
    try {
      await queueMessage(contactId, text, [{ label: "Скачать файлы и лицензию", url: link }]);
      notified = "chat";
    } catch {
      console.error("[beat-store] chat delivery failed", requestId);
    }
  }
  if (notified === "none" && request.client_email && canReceiveAccountEmail(request.client_email)) {
    try {
      await sendAccountEmail({
        to: request.client_email,
        subject: `Бит «${sale.beatTitle}»: файлы и лицензия`,
        text: `${text}\n\n${link}\n\nСсылка личная, не пересылайте её.`,
        html: `<p>${escapeHtml(text)}</p><p><a href="${link}">Скачать файлы и лицензию</a></p><p>Ссылка личная, не пересылайте её.</p>`
      });
      notified = "email";
    } catch {
      console.error("[beat-store] email delivery failed", requestId);
    }
  }
  if (admin) {
    const [owner] = await prisma.$queryRaw<{ user_id: string }[]>`SELECT user_id FROM icecream.partner_accounts WHERE id = ${sale.partnerId}::uuid`;
    if (owner) {
      await sendPartnerNotification({
        id: `${requestId}:admin-delivery`, userId: owner.user_id, kind: "partner_project_update",
        title: "Файлы бита выданы", href: "/dashboard/partner/requests",
        message: `Клиент сообщил об оплате бита «${sale.beatTitle}», ответа не было, и ICECREAMMUSIC выдал файлы по лицензии «${sale.license.title}».`
      });
    }
  }
  return { orderUrl: link, notified };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"]/gu, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[char] ?? char);
}

/* ───────── The buyer's order page ───────── */

export async function readBeatOrder(token: string) {
  const sale = await saleByToken(token);
  if (!sale) return null;
  const request = await requestRow(sale.requestId);
  const files = await readSetting<BeatFiles>(filesKey(sale.beatId));
  const now = Date.now();
  const delivered = sale.status === "delivered";
  const expired = delivered && (!sale.expiresAt || Date.parse(sale.expiresAt) < now);
  const downloads = licenseFiles(sale.license).flatMap((kind) => {
    const file = files?.files[kind];
    return file ? [{ kind, name: file.name, size: file.size, left: Math.max(0, DOWNLOADS_PER_FILE - (sale.downloads[kind] ?? 0)) }] : [];
  });
  return {
    ...view(sale),
    partnerName: sale.partnerName,
    coverUrl: sale.coverUrl,
    buyerName: request?.client_name ?? "",
    confirmed: Boolean(request?.confirmed_at),
    expired,
    downloads: delivered && !expired ? downloads : [],
    canComplain: !delivered && Boolean(request?.confirmed_at) && !sale.complaint &&
      now - Date.parse(sale.createdAt) >= COMPLAINT_AFTER_HOURS * 60 * 60_000,
    complainAfter: new Date(Date.parse(sale.createdAt) + COMPLAINT_AFTER_HOURS * 60 * 60_000).toISOString()
  };
}

export async function beatDownloadResponse(token: string, kind: string): Promise<Response> {
  const sale = await saleByToken(token);
  if (!sale || sale.status !== "delivered" || !sale.expiresAt || Date.parse(sale.expiresAt) < Date.now()) {
    return new Response("Ссылка недействительна или устарела. Попросите партнёра отправить новую.", { status: 410 });
  }
  const allowed = licenseFiles(sale.license);
  if (!(allowed as string[]).includes(kind)) return new Response("Этот файл не входит в лицензию.", { status: 403 });
  const deliveryKind = kind as BeatDeliveryKind;
  if ((sale.downloads[deliveryKind] ?? 0) >= DOWNLOADS_PER_FILE) {
    return new Response("Лимит скачиваний исчерпан. Попросите партнёра отправить новую ссылку.", { status: 429 });
  }
  const files = await readSetting<BeatFiles>(filesKey(sale.beatId));
  const file = files?.files[deliveryKind];
  if (!file) return new Response("Файл не найден.", { status: 404 });
  sale.downloads[deliveryKind] = (sale.downloads[deliveryKind] ?? 0) + 1;
  await writeSetting(saleKey(sale.requestId), sale);
  const suffix = deliveryKind === "trackout" ? "trackout" : deliveryKind.toUpperCase();
  const extension = BEAT_FILE_EXTENSIONS[deliveryKind];
  const safeTitle = sale.beatTitle.replace(/[\p{C}\\/:*?"<>|]/gu, "").trim() || "beat";
  return fileResponse(sale.beatId, file, `${safeTitle} (${suffix}).${extension}`, false);
}

/** The data the licence PDF is built from; only after delivery. */
export async function beatLicenseData(token: string) {
  const sale = await saleByToken(token);
  if (!sale || sale.status !== "delivered" || !sale.deliveredAt) return null;
  const request = await requestRow(sale.requestId);
  return {
    number: sale.number,
    date: sale.deliveredAt,
    beatTitle: sale.beatTitle,
    license: sale.license,
    licensor: sale.licensor || sale.partnerName,
    partnerName: sale.partnerName,
    licensee: request?.client_name ?? ""
  };
}

export async function complainAboutBeatOrder(token: string, note: string) {
  const sale = await saleByToken(token);
  if (!sale) throw new ShowcaseError(404, "Заказ не найден.");
  const order = await readBeatOrder(token);
  if (!order?.canComplain) throw new ShowcaseError(409, "Сообщить о проблеме можно через сутки после заявки, пока файлы не выданы.");
  sale.complaint = { at: new Date().toISOString(), note: note.trim().slice(0, 1500), status: "open" };
  await writeSetting(saleKey(sale.requestId), sale);
  const [owner] = await prisma.$queryRaw<{ user_id: string; slug: string }[]>`
    SELECT user_id, slug FROM icecream.partner_accounts WHERE id = ${sale.partnerId}::uuid
  `;
  if (owner) {
    await sendPartnerNotification({
      id: `${sale.requestId}:complaint`, userId: owner.user_id, kind: "partner_project_update",
      title: "Клиент ждёт файлы бита", href: "/dashboard/partner/requests",
      message: `Клиент сообщил, что оплатил бит «${sale.beatTitle}» (${sale.license.title}), но не получил файлы. Выдайте их в заявке: если ответа не будет 3 дня, ICECREAMMUSIC выдаст файлы сам.`
    });
  }
  await sendTelegramMessage([
    "Жалоба покупателя бита",
    `Партнёр: ${sale.partnerName}${owner ? ` (${owner.slug})` : ""}`,
    `Бит: «${sale.beatTitle}» — ${sale.license.title}, ${sale.license.amount} ₽`,
    `Заказ: ${sale.number}`,
    `Комментарий: ${sale.complaint.note || "—"}`,
    absoluteSiteUrl("/admin/partners/beat-sales")
  ].join("\n")).catch(() => console.error("[beat-store] admin alert failed", sale.requestId));
}

/* ───────── Admin ───────── */

export async function listBeatSales(limit = 200) {
  const rows = await prisma.platform_settings.findMany({
    where: { key: { startsWith: "beat_sale:" } }, orderBy: { created_at: "desc" }, take: limit, select: { value_json: true }
  });
  const sales = rows.map((row) => row.value_json as unknown as BeatSale);
  const ids = [...new Set(sales.map((sale) => sale.partnerId))];
  const partners = ids.length ? await prisma.$queryRaw<{ id: string; slug: string }[]>`
    SELECT id::text, slug FROM icecream.partner_accounts WHERE id = ANY(${ids}::uuid[])
  ` : [];
  const slugs = new Map(partners.map((partner) => [partner.id, partner.slug]));
  return sales
    .map((sale) => ({ ...view(sale), partnerName: sale.partnerName, partnerSlug: slugs.get(sale.partnerId) ?? "", orderUrl: orderUrl(sale) }))
    .sort((a, b) => Number(b.complaint?.status === "open") - Number(a.complaint?.status === "open"));
}

export async function resolveBeatComplaint(requestId: string) {
  if (!UUID.test(requestId)) throw new ShowcaseError(404, "Заказ не найден.");
  const sale = await readSetting<BeatSale>(saleKey(requestId));
  if (!sale?.complaint) throw new ShowcaseError(404, "Жалоба не найдена.");
  sale.complaint = { ...sale.complaint, status: "resolved", resolvedAt: new Date().toISOString() };
  await writeSetting(saleKey(requestId), sale);
}

/* ───────── «Мои биты»: beats and licences outside the moderated showcase ───────── */

export async function readBeatSettings(partnerId: string): Promise<BeatStoreSettings> {
  const stored = await readSetting<Partial<BeatStoreSettings>>(beatSettingsKey(partnerId));
  if (stored) return { licenses: stored.licenses ?? [], licensor: stored.licensor ?? "", rulesAcceptedAt: stored.rulesAcceptedAt ?? null };
  // Licences set before «Мои биты» lived in the showcase profile.
  const showcase = await prisma.partner_showcases.findUnique({ where: { partner_id: partnerId }, select: { draft: true } });
  const profile = (showcase?.draft ?? {}) as Partial<Profile>;
  return { licenses: profile.licenses ?? [], licensor: profile.licensor ?? "", rulesAcceptedAt: profile.beatRulesAcceptedAt ?? null };
}

export async function saveBeatSettings(partnerId: string, input: { licenses: License[]; licensor: string; rulesAccepted: boolean }) {
  if (!input.rulesAccepted) throw new ShowcaseError(400, "Примите правила продажи битов.");
  const current = await readBeatSettings(partnerId);
  const settings: BeatStoreSettings = {
    licenses: input.licenses,
    licensor: input.licensor.trim(),
    // The time of acceptance comes from the server and is kept afterwards.
    rulesAcceptedAt: current.rulesAcceptedAt ?? new Date().toISOString()
  };
  await writeSetting(beatSettingsKey(partnerId), settings);
  return settings;
}

function beatRow(id: string, content: Portfolio, files?: BeatFiles): BeatRow {
  const listed: Partial<Record<BeatFileKind, BeatFileInfo>> = {};
  for (const [kind, file] of Object.entries(files?.files ?? {}) as [BeatFileKind, StoredFile][]) listed[kind] = { name: file.name, size: file.size };
  return {
    id, title: content.title, coverUrl: content.coverUrl, author: content.author ?? "", genre: content.genre ?? "",
    bpm: content.bpm ?? null, musicalKey: content.musicalKey ?? "", url: content.url, addedAt: content.addedAt ?? "",
    files: listed, soldOut: Boolean(files?.soldOut)
  };
}

async function partnerBeatRows(partnerId: string) {
  const rows = await prisma.partner_showcase_portfolio.findMany({ where: { partner_id: partnerId }, select: { id: true, content: true } });
  return rows.flatMap(({ id, content }) => {
    const parsed = portfolioSchema.safeParse(content);
    return parsed.success && parsed.data.forSale ? [{ id, content: parsed.data }] : [];
  }).sort((a, b) => (b.content.addedAt ?? "").localeCompare(a.content.addedAt ?? ""));
}

export async function listPartnerBeats(partnerId: string) {
  const [rows, settings, showcase] = await Promise.all([
    partnerBeatRows(partnerId),
    readBeatSettings(partnerId),
    prisma.partner_showcases.findUnique({ where: { partner_id: partnerId }, select: { published_slug: true, review_status: true, published: true } })
  ]);
  const files = await readBeatFiles(rows.map(({ id }) => id));
  return {
    beats: rows.map(({ id, content }) => beatRow(id, content, files.get(id))),
    settings,
    showcase: showcase ? { exists: true, published: Boolean(showcase.published) && showcase.review_status !== "suspended" } : { exists: false, published: false }
  };
}

export async function savePartnerBeat(partnerId: string, id: string | undefined, input: BeatInput) {
  if (parseShowcasePhotoPath(input.coverUrl)?.partnerId && parseShowcasePhotoPath(input.coverUrl)?.partnerId !== partnerId) {
    throw new ShowcaseError(400, "Выберите обложку из своего кабинета.");
  }
  const showcase = await prisma.partner_showcases.findUnique({ where: { partner_id: partnerId }, select: { partner_id: true } });
  if (!showcase) throw new ShowcaseError(409, "Сначала создайте витрину: биты показываются на ней.");
  if (!(await readBeatSettings(partnerId)).rulesAcceptedAt) throw new ShowcaseError(400, "Сначала примите правила продажи битов.");
  const rows = await partnerBeatRows(partnerId);
  const existing = id ? rows.find((row) => row.id === id) : undefined;
  if (id && !existing) throw new ShowcaseError(404, "Бит не найден.");
  if (!id && rows.length >= MAX_BEATS) throw new ShowcaseError(409, `Можно загрузить до ${MAX_BEATS} битов. Удалите старый, чтобы добавить новый.`);
  const content = portfolioSchema.parse({
    ...(existing?.content ?? {}),
    kind: "audio", forSale: true, rightsConfirmed: true, featured: existing?.content.featured ?? false,
    title: input.title, coverUrl: input.coverUrl, author: input.author, genre: input.genre,
    bpm: input.bpm ?? undefined, musicalKey: input.musicalKey, url: input.url,
    client: existing?.content.client ?? "", role: existing?.content.role ?? "", description: existing?.content.description ?? "",
    addedAt: existing?.content.addedAt ?? new Date().toISOString()
  });
  const json = content as unknown as Prisma.InputJsonValue;
  if (existing) {
    await prisma.partner_showcase_portfolio.updateMany({ where: { id: existing.id, partner_id: partnerId }, data: { content: json } });
    return beatRow(existing.id, content, (await readBeatFiles([existing.id])).get(existing.id));
  }
  const created = await prisma.partner_showcase_portfolio.create({ data: { partner_id: partnerId, content: json }, select: { id: true } });
  return beatRow(created.id, content);
}

export async function deletePartnerBeat(partnerId: string, id: string) {
  if (!UUID.test(id)) throw new ShowcaseError(404, "Бит не найден.");
  const rows = await partnerBeatRows(partnerId);
  if (!rows.some((row) => row.id === id)) throw new ShowcaseError(404, "Бит не найден.");
  await prisma.partner_showcase_portfolio.deleteMany({ where: { id, partner_id: partnerId } });
  await forgetBeat(partnerId, id);
}

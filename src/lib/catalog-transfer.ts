/**
 * Catalog transfer requests on the server. Stored in platform_settings `catalog_transfer:<userId>`
 * (a list per artist, row-locked on change), no migration. See catalog-transfer-shared.ts.
 */
import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  TRANSFER_EDITABLE,
  TRANSFER_IMPRINT,
  TRANSFER_OPEN,
  TRANSFER_STATUS_HINT,
  TRANSFER_STATUS_LABEL,
  nextTransferContractNumber,
  TRANSFER_CONTRACT_COUNTERSIGNED,
  releasesCount,
  upcForms,
  validateTransferDraft,
  type CatalogTransferRelease,
  type CatalogTransferRequest,
  type CatalogTransferStatus,
  type TransferContractSigned,
  type TransferDraftInput
} from "@/lib/catalog-transfer-shared";
import { buildTransferContractDocx, buildTransferContractHtml, readOurSignature, transferContractFileName, type TransferContractInput } from "@/lib/catalog-transfer-contract";
import { TRANSFER_CONTRACT_TEMPLATE_VERSION } from "@/lib/catalog-transfer-contract-template";
import { getContractSigner, getUserContractStatus } from "@/lib/contract-verification";
import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";

const PREFIX = "catalog_transfer:";
const key = (userId: string) => `${PREFIX}${userId}`;
const bareUpc = (upc: string) => upc.replace(/^0+/u, "");

type Db = PrismaClient | Prisma.TransactionClient;

export class CatalogTransferError extends Error {
  constructor(message: string, readonly errors: Record<string, string> = {}) {
    super(message);
  }
}

const STATUSES: CatalogTransferStatus[] = ["review", "changes", "sent", "transferring", "done", "rejected", "withdrawn"];

function parseList(value: unknown): CatalogTransferRequest[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is CatalogTransferRequest =>
      Boolean(item) && typeof item === "object" && typeof (item as CatalogTransferRequest).id === "string" && STATUSES.includes((item as CatalogTransferRequest).status) && Array.isArray((item as CatalogTransferRequest).releases)
  );
}

export async function listUserTransfers(db: Db, userId: string): Promise<CatalogTransferRequest[]> {
  if (!(db as { platform_settings?: unknown }).platform_settings) return [];
  const row = await db.platform_settings.findUnique({ where: { key: key(userId) }, select: { value_json: true } });
  return parseList(row?.value_json).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function lockList(tx: Prisma.TransactionClient, userId: string, actorId: string): Promise<CatalogTransferRequest[]> {
  const k = key(userId);
  await tx.platform_settings.upsert({ where: { key: k }, create: { id: randomUUID(), key: k, value_json: [], updated_by_id: actorId }, update: {} });
  await tx.$executeRaw`SELECT 1 FROM icecream.platform_settings WHERE key = ${k} FOR UPDATE`;
  const row = await tx.platform_settings.findUnique({ where: { key: k }, select: { value_json: true } });
  return parseList(row?.value_json);
}

async function saveList(tx: Prisma.TransactionClient, userId: string, list: CatalogTransferRequest[], actorId: string) {
  await tx.platform_settings.update({ where: { key: key(userId) }, data: { value_json: list as unknown as Prisma.InputJsonValue, updated_by_id: actorId } });
}

/** UPCs and ISRCs of the draft that already belong to another account here (hijack guard). */
export async function findForeignCodes(db: Db, userId: string, releases: CatalogTransferRelease[]) {
  const upcs = releases.flatMap((release) => (release.upc ? upcForms(release.upc) : []));
  const isrcs = releases.flatMap((release) => release.tracks.map((track) => track.isrc)).filter(Boolean);
  const [releaseRows, trackRows] = await Promise.all([
    upcs.length ? db.release.findMany({ where: { upc: { in: upcs }, userId: { not: userId } }, select: { upc: true, title: true } }) : [],
    isrcs.length ? db.track.findMany({ where: { isrc: { in: isrcs }, release: { userId: { not: userId } } }, select: { isrc: true, title: true } }) : []
  ]);
  return {
    upcs: releaseRows.map((row) => ({ code: row.upc ?? "", title: row.title })),
    isrcs: trackRows.map((row) => ({ code: row.isrc ?? "", title: row.title }))
  };
}

/** The artist's UPCs already in his own cabinet: those need no transfer. */
async function findOwnUpcs(db: Db, userId: string, releases: CatalogTransferRelease[]) {
  const upcs = releases.flatMap((release) => (release.upc ? upcForms(release.upc) : []));
  if (upcs.length === 0) return [];
  const rows = await db.release.findMany({ where: { upc: { in: upcs }, userId }, select: { upc: true } });
  return rows.map((row) => bareUpc(row.upc ?? ""));
}

/** Requests one artist may have waiting for our check at once. */
const MAX_WAITING = 10;

/** The same UPC in another open request of this artist. Called under the lock: a double click can't send one catalogue twice. */
function refuseTaken(list: CatalogTransferRequest[], releases: CatalogTransferRelease[], ownRequestId?: string) {
  const taken = new Map<string, string>();
  for (const item of list) {
    if (item.id === ownRequestId || !TRANSFER_OPEN.includes(item.status)) continue;
    for (const release of item.releases) taken.set(bareUpc(release.upc), item.previousDistributor);
  }
  const errors: Record<string, string> = {};
  releases.forEach((release, index) => {
    const from = taken.get(bareUpc(release.upc));
    if (from !== undefined) errors[`r${index}.upc`] = `Этот релиз уже есть в другой вашей заявке (${from}).`;
  });
  if (Object.keys(errors).length > 0) throw new CatalogTransferError("Проверьте отмеченные поля.", errors);
}

async function checkDraft(db: Db, userId: string, input: TransferDraftInput) {
  const { value, errors } = validateTransferDraft(input, { requireConsent: true });
  if (!value) throw new CatalogTransferError("Проверьте отмеченные поля.", errors);
  const own = new Set(await findOwnUpcs(db, userId, value.releases));
  value.releases.forEach((release, index) => {
    if (own.has(bareUpc(release.upc))) errors[`r${index}.upc`] = "Этот релиз уже есть у вас в кабинете, переносить его не нужно.";
  });
  if (Object.keys(errors).length > 0) throw new CatalogTransferError("Проверьте отмеченные поля.", errors);
  return value;
}

/** What the artist signs with: his main contract, with the signature on it checked to be readable. */
export interface TransferSigning {
  mainNumber: number;
  mainSignedAt: string;
  email: string;
  ip: string | null;
}

export async function prepareTransferSigning(prisma: PrismaClient, userId: string, ip: string | null): Promise<TransferSigning> {
  const signer = await getContractSigner({ prisma, userId });
  if (!signer?.signature) throw new CatalogTransferError("Не получилось взять вашу подпись из договора. Попробуйте ещё раз, а если не поможет, напишите в поддержку.");
  return { mainNumber: signer.contractNumber, mainSignedAt: signer.signedAt, email: signer.email, ip };
}

/** Signing again (the releases changed) keeps the contract's number. */
function signContract(list: CatalogTransferRequest[], signing: TransferSigning, now: Date, previous?: TransferContractSigned): TransferContractSigned {
  return {
    number: previous?.mainNumber === signing.mainNumber ? previous.number : nextTransferContractNumber(signing.mainNumber, list),
    date: moscowDay(now),
    signedAt: now.toISOString(),
    template: TRANSFER_CONTRACT_TEMPLATE_VERSION,
    ...signing
  };
}

const moscowDay = (now: Date) => new Date(now.getTime() + 3 * 60 * 60_000).toISOString().slice(0, 10);

/** A request sent before contracts were signed with it: the artist signs it now. */
export async function signTransferRequest(prisma: PrismaClient, params: { userId: string; requestId: string; signing: TransferSigning }): Promise<{ request: CatalogTransferRequest; fresh: boolean }> {
  return prisma.$transaction(async (tx) => {
    const list = await lockList(tx, params.userId, params.userId);
    const item = list.find((entry) => entry.id === params.requestId);
    if (!item) throw new CatalogTransferError("Заявка не найдена.");
    if (item.contract) return { request: item, fresh: false };
    if (!TRANSFER_OPEN.includes(item.status)) throw new CatalogTransferError("Эта заявка уже закрыта.");
    const now = new Date();
    item.contract = signContract(list, params.signing, now);
    item.updatedAt = now.toISOString();
    await saveList(tx, params.userId, list, params.userId);
    return { request: item, fresh: true };
  });
}

async function contractInput(prisma: PrismaClient, userId: string, releases: CatalogTransferRelease[], contract: TransferContractSigned, signatures: { artist: boolean; ours: boolean }): Promise<TransferContractInput> {
  const signer = await getContractSigner({ prisma, userId, signedAt: contract.mainSignedAt });
  if (!signer) throw new CatalogTransferError("Не найден основной договор артиста.");
  if (signatures.artist && !signer.signature) throw new CatalogTransferError("Не удалось загрузить подпись артиста. Попробуйте ещё раз.");
  const ourSignature = signatures.ours ? await readOurSignature() : null;
  if (signatures.ours && !ourSignature) throw new CatalogTransferError("Не удалось загрузить нашу подпись.");
  return {
    template: contract.template,
    number: contract.number,
    date: contract.date,
    mainNumber: contract.mainNumber,
    mainDate: contract.mainSignedAt,
    party: { ...signer, email: contract.email },
    releases,
    artistSignature: signatures.artist ? signer.signature : null,
    ourSignature
  };
}

/** The contract as the artist will sign it, before he does: no signatures yet. */
export async function previewTransferContract(prisma: PrismaClient, params: { userId: string; input: TransferDraftInput | null; requestId?: string }): Promise<string> {
  const list = await listUserTransfers(prisma, params.userId);
  const sent = list.find((item) => item.id === params.requestId);
  const draft = params.input ? validateTransferDraft(params.input) : null;
  const releases = draft ? draft.value?.releases : sent?.releases;
  if (!releases) throw new CatalogTransferError(draft ? "Сначала исправьте отмеченные поля." : "Заявка не найдена.", draft?.errors);
  const signer = await getContractSigner({ prisma, userId: params.userId });
  if (!signer) throw new CatalogTransferError("Не найден ваш основной договор.");
  const contract = signContract(list, { mainNumber: signer.contractNumber, mainSignedAt: signer.signedAt, email: signer.email, ip: null }, new Date(), sent?.contract);
  return buildTransferContractHtml(await contractInput(prisma, params.userId, releases, contract, { artist: false, ours: false }));
}

/** The contract of a sent request. The admin's copy is signed by both sides at once, the artist's once we took the request on. */
export async function loadTransferContract(prisma: PrismaClient, params: { userId: string; requestId: string; format: "docx" | "html"; forAdmin: boolean }): Promise<{ body: Buffer | string; fileName: string } | null> {
  const item = (await listUserTransfers(prisma, params.userId)).find((entry) => entry.id === params.requestId);
  if (!item?.contract) return null;
  const input = await contractInput(prisma, params.userId, item.releases, item.contract, { artist: true, ours: params.forAdmin || TRANSFER_CONTRACT_COUNTERSIGNED.includes(item.status) });
  return {
    body: params.format === "docx" ? buildTransferContractDocx(input) : buildTransferContractHtml(input),
    fileName: transferContractFileName(item.contract.number, input.party.fullName)
  };
}

export async function createTransferRequest(prisma: PrismaClient, params: { userId: string; input: TransferDraftInput; signing: TransferSigning }): Promise<CatalogTransferRequest> {
  const value = await checkDraft(prisma, params.userId, params.input);
  return prisma.$transaction(async (tx) => {
    const list = await lockList(tx, params.userId, params.userId);
    // Several at once are fine (one per previous distributor), the same release twice is not.
    if (list.filter((item) => TRANSFER_EDITABLE.includes(item.status)).length >= MAX_WAITING) {
      throw new CatalogTransferError(`На проверке уже ${MAX_WAITING} ваших заявок. Дополните одну из них или дождитесь ответа.`);
    }
    refuseTaken(list, value.releases);
    const signedAt = new Date();
    const now = signedAt.toISOString();
    const created: CatalogTransferRequest = {
      id: randomUUID(),
      userId: params.userId,
      previousDistributor: value.previousDistributor,
      releases: value.releases,
      artistLinks: value.artistLinks,
      contract: signContract(list, params.signing, signedAt),
      status: "review",
      comment: null,
      history: [{ status: "review", at: now, by: "artist", note: null }],
      createdAt: now,
      updatedAt: now
    };
    await saveList(tx, params.userId, [created, ...list], params.userId);
    return created;
  });
}

/** The artist edits a request on review or sent back for changes; it goes back on review. */
export async function updateTransferRequest(prisma: PrismaClient, params: { userId: string; requestId: string; input: TransferDraftInput; signing: TransferSigning }): Promise<CatalogTransferRequest> {
  const value = await checkDraft(prisma, params.userId, params.input);
  return prisma.$transaction(async (tx) => {
    const list = await lockList(tx, params.userId, params.userId);
    const item = list.find((entry) => entry.id === params.requestId);
    if (!item) throw new CatalogTransferError("Заявка не найдена.");
    if (!TRANSFER_EDITABLE.includes(item.status)) throw new CatalogTransferError("Эту заявку уже нельзя изменить.");
    refuseTaken(list, value.releases, item.id);
    const signedAt = new Date();
    const now = signedAt.toISOString();
    item.contract = signContract(list, params.signing, signedAt, item.contract);
    item.previousDistributor = value.previousDistributor;
    item.releases = value.releases;
    item.artistLinks = value.artistLinks;
    if (item.status !== "review") item.history.push({ status: "review", at: now, by: "artist", note: "Заявка исправлена" });
    item.status = "review";
    item.updatedAt = now;
    await saveList(tx, params.userId, list, params.userId);
    return item;
  });
}

export async function withdrawTransferRequest(prisma: PrismaClient, params: { userId: string; requestId: string }): Promise<CatalogTransferRequest> {
  return prisma.$transaction(async (tx) => {
    const list = await lockList(tx, params.userId, params.userId);
    const item = list.find((entry) => entry.id === params.requestId);
    if (!item) throw new CatalogTransferError("Заявка не найдена.");
    if (!TRANSFER_EDITABLE.includes(item.status)) throw new CatalogTransferError("Заявка уже передана на перенос, отозвать её можно через поддержку.");
    const now = new Date().toISOString();
    item.status = "withdrawn";
    item.updatedAt = now;
    item.history.push({ status: "withdrawn", at: now, by: "artist", note: null });
    await saveList(tx, params.userId, list, params.userId);
    return item;
  });
}

/** Which status the admin may move a request to from where it is. */
const ADMIN_MOVES: Record<CatalogTransferStatus, CatalogTransferStatus[]> = {
  review: ["changes", "sent", "rejected"],
  changes: ["review", "rejected"],
  sent: ["transferring", "done", "changes", "rejected"],
  transferring: ["done", "sent", "rejected"],
  done: ["transferring"],
  rejected: ["review"],
  withdrawn: []
};

export function adminMovesFrom(status: CatalogTransferStatus): CatalogTransferStatus[] {
  return ADMIN_MOVES[status];
}

export async function setTransferStatus(
  prisma: PrismaClient,
  params: { userId: string; requestId: string; adminId: string; status: unknown; note: unknown; seenAt?: unknown }
): Promise<CatalogTransferRequest> {
  const status = STATUSES.find((item) => item === params.status);
  if (!status) throw new CatalogTransferError("Неизвестный статус.");
  const note = typeof params.note === "string" ? params.note.trim().slice(0, 1000) : "";
  if ((status === "changes" || status === "rejected") && note.length < 3) throw new CatalogTransferError("Напишите артисту, что не так.");
  const done = await prisma.$transaction(async (tx) => {
    const list = await lockList(tx, params.userId, params.adminId);
    const item = list.find((entry) => entry.id === params.requestId);
    if (!item) throw new CatalogTransferError("Заявка не найдена.");
    // The artist may have edited it since the admin opened the page: the downloaded sheet would be an old one.
    if (typeof params.seenAt === "string" && params.seenAt !== item.updatedAt) throw new CatalogTransferError("Заявка изменилась, пока страница была открыта. Показываем новую версию: проверьте её и скачайте таблицу заново.");
    if (!ADMIN_MOVES[item.status].includes(status)) throw new CatalogTransferError(`Из статуса «${TRANSFER_STATUS_LABEL[item.status]}» нельзя перейти в «${TRANSFER_STATUS_LABEL[status]}».`);
    const now = new Date().toISOString();
    item.status = status;
    item.updatedAt = now;
    if (status === "changes" || status === "rejected") item.comment = note;
    else if (note) item.comment = note;
    item.history.push({ status, at: now, by: "admin", note: note || null });
    await saveList(tx, params.userId, list, params.adminId);
    return item;
  });
  await notifyTransferStatus(prisma, done);
  return done;
}

export async function notifyTransferStatus(prisma: PrismaClient, request: CatalogTransferRequest) {
  const label = TRANSFER_STATUS_LABEL[request.status];
  const count = request.releases.length;
  const releases = releasesCount(count);
  const comment = request.comment && (request.status === "changes" || request.status === "rejected") ? ` Комментарий: ${request.comment}` : "";
  await deliverUserNotificationSafely(prisma, {
    id: `catalog-transfer-${request.id}-${request.status}-${request.history.length}`,
    userId: request.userId,
    kind: "catalog_transfer_status",
    title: `Перенос каталога: ${label.toLowerCase()}`,
    message: `Заявка на перенос (${releases} из ${request.previousDistributor}). ${TRANSFER_STATUS_HINT[request.status]}${comment}`,
    href: "/dashboard/catalog-transfer",
    sendEmail: true,
    sendTelegram: true,
    sendVk: true
  });
}

export interface AdminTransferRequest extends CatalogTransferRequest {
  user: { id: string; name: string | null; email: string | null };
  contractName: string | null;
  verificationId: string | null;
  foreign: { upcs: Array<{ code: string; title: string }>; isrcs: Array<{ code: string; title: string }> };
  /** The same UPC in another artist's open request. */
  claimedByOthers: Array<{ code: string; artist: string }>;
  /** «GUT200658–200697»: the codes taken for this request. */
  guts?: string | null;
}

export async function listTransfersForAdmin(prisma: PrismaClient): Promise<AdminTransferRequest[]> {
  const rows = await prisma.platform_settings.findMany({ where: { key: { startsWith: PREFIX } }, select: { value_json: true } });
  const requests = rows.flatMap((row) => parseList(row.value_json)).filter((item) => item.status !== "withdrawn");
  const userIds = [...new Set(requests.map((item) => item.userId))];
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } });
  const byId = new Map(users.map((user) => [user.id, user]));
  const contracts = await loadContracts(prisma, userIds);
  const rank = (status: CatalogTransferStatus) => ["review", "sent", "transferring", "changes", "done", "rejected"].indexOf(status);
  const claims = new Map<string, Set<string>>();
  for (const item of requests.filter((entry) => TRANSFER_OPEN.includes(entry.status))) {
    for (const release of item.releases) claims.set(bareUpc(release.upc), (claims.get(bareUpc(release.upc)) ?? new Set<string>()).add(item.userId));
  }
  const nameOf = (userId: string) => contracts.get(userId)?.name || byId.get(userId)?.name || byId.get(userId)?.email || userId;
  const result: AdminTransferRequest[] = [];
  for (const item of requests) {
    const open = TRANSFER_OPEN.includes(item.status);
    result.push({
      ...item,
      user: byId.get(item.userId) ?? { id: item.userId, name: null, email: null },
      contractName: contracts.get(item.userId)?.name ?? null,
      verificationId: contracts.get(item.userId)?.id ?? null,
      foreign: open ? await findForeignCodes(prisma, item.userId, item.releases) : { upcs: [], isrcs: [] },
      claimedByOthers: open
        ? item.releases.flatMap((release) => [...(claims.get(bareUpc(release.upc)) ?? [])].filter((userId) => userId !== item.userId).map((userId) => ({ code: release.upc, artist: nameOf(userId) })))
        : []
    });
  }
  return result.sort((a, b) => rank(a.status) - rank(b.status) || a.createdAt.localeCompare(b.createdAt)).slice(0, 300);
}

/** Each artist's contract: signer's full name and the verification id (for its PDF in the admin). */
async function loadContracts(prisma: PrismaClient, userIds: string[]) {
  const out = new Map<string, { id: string | null; name: string | null }>();
  for (const userId of userIds) {
    const status = await getUserContractStatus({ prisma, userId }).catch(() => null);
    if (status) out.set(userId, { id: status.verificationId, name: status.signerData?.fullName || null });
  }
  return out;
}

/** Open requests by UPC (leading zeros dropped, as the catalog check does), for the Zvonko catalog check («Заявка на перенос — артист»). */
export async function openTransfersByUpc(prisma: PrismaClient): Promise<Map<string, { requestId: string; userId: string; userName: string }>> {
  const rows = await prisma.platform_settings.findMany({ where: { key: { startsWith: PREFIX } }, select: { value_json: true } });
  const requests = rows.flatMap((row) => parseList(row.value_json)).filter((item) => ["sent", "transferring", "review"].includes(item.status))
    // One already sent to Zvonko wins over another artist's unchecked claim to the same UPC.
    .sort((a, b) => Number(a.status !== "review") - Number(b.status !== "review"));
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(requests.map((item) => item.userId))] } }, select: { id: true, name: true, email: true } });
  const names = new Map(users.map((user) => [user.id, user.name || user.email || user.id]));
  const out = new Map<string, { requestId: string; userId: string; userName: string }>();
  for (const item of requests) {
    for (const release of item.releases) {
      if (!release.boundReleaseId) out.set(release.upc.replace(/^0+/u, ""), { requestId: item.id, userId: item.userId, userName: names.get(item.userId) ?? item.userId });
    }
  }
  return out;
}

/**
 * After binding from Zvonko's catalog: marks the artist's transferred releases as arrived; a request
 * whose every release arrived becomes «Готово» and the artist is told.
 */
export async function markTransferredReleases(prisma: PrismaClient, params: { userId: string; adminId: string; bound: Array<{ upc: string; releaseId: string }> }) {
  const byUpc = new Map(params.bound.map((item) => [item.upc.replace(/^0+/u, ""), item.releaseId]));
  const fresh: CatalogTransferRelease[] = [];
  const finished = await prisma.$transaction(async (tx) => {
    const list = await lockList(tx, params.userId, params.adminId);
    const now = new Date().toISOString();
    const completed: CatalogTransferRequest[] = [];
    // Bound just now, or earlier by hand: either way the release is in the artist's cabinet.
    const waiting = list.filter((item) => ["review", "sent", "transferring"].includes(item.status));
    const missing = waiting.flatMap((item) => item.releases.filter((release) => !release.boundReleaseId).flatMap((release) => upcForms(release.upc)));
    const inCabinet = missing.length ? await tx.release.findMany({ where: { userId: params.userId, status: "approved", upc: { in: missing } }, select: { id: true, upc: true } }) : [];
    for (const row of inCabinet) if (row.upc && !byUpc.has(bareUpc(row.upc))) byUpc.set(bareUpc(row.upc), row.id);
    let changed = false;
    for (const item of waiting) {
      let arrived = false;
      for (const release of item.releases) {
        const releaseId = byUpc.get(release.upc.replace(/^0+/u, ""));
        if (releaseId && !release.boundReleaseId) {
          release.boundReleaseId = releaseId;
          fresh.push(release);
          arrived = true;
        }
      }
      if (!arrived) continue;
      changed = true;
      item.updatedAt = now;
      if (item.releases.every((release) => release.boundReleaseId)) {
        item.status = "done";
        item.history.push({ status: "done", at: now, by: "admin", note: "Релизы появились в кабинете" });
        completed.push(item);
      }
    }
    if (changed) await saveList(tx, params.userId, list, params.adminId);
    return completed;
  });
  for (const release of fresh) await fillFromRequest(prisma, release).catch((error) => console.error("[catalog-transfer] release details failed", error));
  for (const item of finished) await notifyTransferStatus(prisma, item);
  return finished;
}

/**
 * Zvonko's export has no genre, label or explicit mark, but the artist wrote them in his request.
 * A label with a rate of its own is left to the admin: its name on a release changes the artist's share.
 */
async function fillFromRequest(prisma: PrismaClient, release: CatalogTransferRelease) {
  const id = release.boundReleaseId;
  if (!id) return;
  if (release.genre) await prisma.release.updateMany({ where: { id, genre: "Не указан" }, data: { genre: release.genre } });
  if (release.imprint && release.imprint !== TRANSFER_IMPRINT) {
    const rated = await prisma.label_commission_rates.findFirst({ where: { label_name: { equals: release.imprint, mode: "insensitive" } }, select: { id: true } });
    if (!rated) await prisma.release.updateMany({ where: { id, labelName: null }, data: { labelName: release.imprint } });
  }
  const explicit = release.tracks.filter((track) => track.explicit).map((track) => track.isrc);
  if (explicit.length > 0) await prisma.track.updateMany({ where: { releaseId: id, isrc: { in: explicit } }, data: { explicit: true } });
}

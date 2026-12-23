import { createHash, randomUUID } from "node:crypto";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { POST as draftPost, PATCH as draftPatch } from "@/app/api/releases/draft/route";
import { POST as submitPost } from "@/app/api/releases/submit/route";
import { getImprintState } from "@/lib/imprint";
import { readAudioInfo, readImageSize } from "@/lib/partner-api-media";
import { absoluteUrl, type PartnerApiContext } from "@/lib/partner-api-v1";
import { readPartnerApiSubscription } from "@/lib/partner-api-subscription";
import { getPartnerPlatformMember } from "@/lib/partner-platform";
import { partnerPlatformCommissionTier, readPartnerPlatformMark, withPartnerPlatformMark } from "@/lib/partner-platform-release";
import { deliverPartnerWebhookSafe } from "@/lib/partner-platform-webhooks";
import { prisma } from "@/lib/prisma";
import { runAsReleaseActor } from "@/lib/release-actor";
import { normalizeReleaseCoverUrl } from "@/lib/release-cover";
import { releaseSubmissionDataSchema, validateReleaseSubmission, type ReleaseSubmissionData, type ReleaseValidationIssue } from "@/lib/release-policy";
import { buildPartnerAccountPaymentUsage, mergeReleaseRolesPaymentUsage } from "@/lib/release-quota";
import { createPresignedUpload, resolveStoredFileUrl, streamStoredObject } from "@/lib/s3";

/**
 * Releases through the partner API: the partner's own site uploads files straight to our storage,
 * creates a draft with plain JSON and sends it to our moderation. Under the hood the draft and the
 * submission run through the same code as our release wizard, on behalf of the partner's account,
 * so the checks, the imprint, the partner code and the commission are exactly those of the cabinet.
 */

export class PartnerApiReleaseError extends Error {
  constructor(public status: number, public code: string, message: string, public issues: ReleaseValidationIssue[] = []) {
    super(message);
  }
}

// ---------- uploads ----------

const UPLOAD_TYPES = {
  audio: { "audio/wav": ["wav"], "audio/x-wav": ["wav"], "audio/flac": ["flac"] },
  cover: { "image/jpeg": ["jpg", "jpeg"], "image/png": ["png"], "image/webp": ["webp"] }
} as const satisfies Record<string, Record<string, readonly string[]>>;

const uploadSchema = z.object({
  kind: z.enum(["audio", "cover"]),
  fileName: z.string().trim().min(1).max(200),
  contentType: z.string().trim().toLowerCase()
});

function safeFileName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/gu, "_").replace(/_+/gu, "_").replace(/^\.+/u, "").slice(0, 120) || "file";
}

function rootFor(kind: "audio" | "cover", userId: string): string {
  return `${kind === "cover" ? "previews" : "uploads"}/${userId}/`;
}

/** A one-time PUT address (30 minutes) for one file; the file key goes into the release body. */
export async function apiCreateUpload(context: PartnerApiContext, body: unknown) {
  const parsed = uploadSchema.safeParse(body);
  if (!parsed.success) throw new PartnerApiReleaseError(400, "invalid", "Нужны kind (audio или cover), fileName и contentType.");
  const { kind, contentType } = parsed.data;
  const allowed = UPLOAD_TYPES[kind] as Record<string, readonly string[]>;
  const extensions = allowed[contentType];
  if (!extensions) {
    throw new PartnerApiReleaseError(415, "unsupported_type", kind === "audio" ? "Аудио — только WAV или FLAC (audio/wav, audio/flac)." : "Обложка — JPG, PNG или WebP.");
  }
  const named = safeFileName(parsed.data.fileName);
  // A name of only non-Latin letters (Cyrillic, say) keeps just its extension.
  const fileName = /^[_.-]*\.[a-z0-9]+$/iu.test(named) ? `${kind}${named.slice(named.lastIndexOf("."))}` : named;
  const extension = fileName.split(".").at(-1)?.toLowerCase() ?? "";
  if (!extensions.includes(extension)) throw new PartnerApiReleaseError(415, "unsupported_type", `Расширение файла не подходит к ${contentType}.`);
  const storageKey = `${rootFor(kind, context.partner.userId)}api-${Date.now()}-${randomUUID().slice(0, 8)}-${fileName}`;
  const signed = await createPresignedUpload({ key: storageKey, contentType, expiresIn: 30 * 60 });
  return {
    file: storageKey,
    upload: { method: "PUT", url: signed.url, headers: { "Content-Type": contentType }, expiresInSec: 30 * 60 }
  };
}

// ---------- reading what was uploaded ----------

const PROBE_BYTES = 256 * 1024;

async function readHead(storageKey: string): Promise<{ bytes: Uint8Array; total: number | null } | null> {
  const object = await streamStoredObject({ key: storageKey, range: `bytes=0-${PROBE_BYTES - 1}` }).catch(() => null);
  if (!object) return null;
  const reader = object.body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  while (length < PROBE_BYTES) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    parts.push(value);
    length += value.length;
  }
  await reader.cancel().catch(() => undefined);
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  const total = Number(object.contentRange?.split("/")[1]) || object.contentLength || null;
  return { bytes, total };
}

function fileRef(storageKey: string, extra: Record<string, unknown>) {
  const url = resolveStoredFileUrl({ storageKey }) ?? `/api/uploads/object/${storageKey.split("/").map(encodeURIComponent).join("/")}`;
  return { storageKey, url, fileName: storageKey.split("/").at(-1) ?? "file", ...extra };
}

// ---------- the release body ----------

const isoDay = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/u, "дата в формате ГГГГ-ММ-ДД");
const personName = z.string().trim().min(1).max(160);

const trackBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(200).optional(),
  audio: z.string().trim().min(1),
  isrc: z.string().trim().max(20).optional(),
  language: z.string().trim().max(40).optional(),
  explicit: z.boolean().optional(),
  /** Focus track of an EP or album (stores promote it first). */
  focus: z.boolean().optional(),
  instrumental: z.boolean().optional(),
  live: z.boolean().optional(),
  cover: z.boolean().optional(),
  remix: z.boolean().optional(),
  lyrics: z.string().max(20000).optional(),
  previewStart: z.string().trim().regex(/^\d{2}:\d{2}$/u).optional(),
  authors: z.object({ music: z.array(personName).min(1).max(20), lyrics: z.array(personName).max(20).default([]) }),
  performers: z.array(z.object({ name: personName, role: z.enum(["feat", "coperformer", "producer", "remixer"]) })).max(20).optional(),
  ai: z.enum(["none", "assisted", "full", "music", "lyrics", "processed"]).optional()
});

const releaseBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(200).optional(),
  type: z.enum(["single", "ep", "album"]),
  genre: z.string().trim().min(1).max(60),
  subgenre: z.string().trim().max(60).optional(),
  language: z.string().trim().min(1).max(40),
  artists: z.array(z.object({ name: personName, role: z.enum(["main", "feat", "remixer"]).default("main") })).min(1).max(20),
  releaseDate: isoDay,
  startDate: isoDay.optional(),
  preorderDate: isoDay.optional(),
  upc: z.string().trim().max(20).optional(),
  /** Your approved imprint (the default); another name is refused. */
  label: z.string().trim().max(120).optional(),
  cover: z.string().trim().min(1),
  /** One of the partner's platform artists the release belongs to (see GET /artists). */
  artistId: z.string().uuid().optional(),
  territory: z.enum(["all", "cis"]).default("all"),
  comment: z.string().trim().max(2000).optional(),
  transfer: z.object({ fromDistributor: z.string().trim().min(1).max(80), originalReleaseDate: isoDay }).optional(),
  tracks: z.array(trackBodySchema).min(1).max(40)
});

export type PartnerApiReleaseBody = z.infer<typeof releaseBodySchema>;

const RELEASE_ROLE = { main: "Исполнитель", feat: "feat.", remixer: "Remixer" } as const;
const TRACK_ROLE = { feat: "feat.", coperformer: "Соисполнитель", producer: "Продюсер", remixer: "Remixer" } as const;

function zodIssues(error: z.ZodError): ReleaseValidationIssue[] {
  return error.issues.map((issue) => ({ code: "invalid", field: issue.path.join(".") || "body", message: issue.message }));
}

/** The API body → the release wizard's submission data, with every file checked in our storage. */
async function toSubmissionData(context: PartnerApiContext, body: PartnerApiReleaseBody): Promise<ReleaseSubmissionData> {
  const userId = context.partner.userId;
  const issues: ReleaseValidationIssue[] = [];
  const ownFile = (key: string, kind: "audio" | "cover") => key.startsWith(rootFor(kind, userId)) && !key.includes("..");

  let cover: { url: string; ref: ReturnType<typeof fileRef>; meta: { mimeType: string; sizeBytes: number; width: number; height: number } } | null = null;
  if (!ownFile(body.cover, "cover")) {
    issues.push({ code: "invalid", field: "cover", message: "cover: укажите file из POST /uploads с kind=cover." });
  } else {
    const head = await readHead(body.cover);
    const size = head ? readImageSize(head.bytes) : null;
    if (!head) issues.push({ code: "not_uploaded", field: "cover", message: "Обложка не найдена в хранилище: загрузите файл по адресу из POST /uploads." });
    else if (!size) issues.push({ code: "invalid", field: "cover", message: "Обложка не читается: нужен JPG, PNG или WebP." });
    else {
      const ref = fileRef(body.cover, { contentType: size.mimeType, sizeBytes: head.total ?? head.bytes.length, width: size.width, height: size.height });
      cover = { url: ref.url, ref, meta: { mimeType: size.mimeType, sizeBytes: head.total ?? head.bytes.length, width: size.width, height: size.height } };
    }
  }

  const releasePersons = body.artists.map((artist) => ({ name: artist.name, role: RELEASE_ROLE[artist.role] }));
  const tracks = await Promise.all(
    body.tracks.map(async (track, index) => {
      let audioFile: ReturnType<typeof fileRef> | undefined;
      let durationSec: number | null = null;
      if (!ownFile(track.audio, "audio")) {
        issues.push({ code: "invalid", field: `tracks.${index}.audio`, message: `tracks.${index}.audio: укажите file из POST /uploads с kind=audio.` });
      } else {
        const head = await readHead(track.audio);
        const info = head ? readAudioInfo(head.bytes, head.total) : null;
        if (!head) issues.push({ code: "not_uploaded", field: `tracks.${index}.audio`, message: `Аудио трека №${index + 1} не найдено в хранилище.` });
        else if (!info) issues.push({ code: "invalid", field: `tracks.${index}.audio`, message: `Аудио трека №${index + 1} не читается: нужен WAV или FLAC.` });
        else {
          audioFile = fileRef(track.audio, { contentType: info.contentType, sizeBytes: head.total ?? head.bytes.length });
          durationSec = info.durationSec;
        }
      }
      const persons = [
        ...releasePersons.filter((person) => person.role !== "Remixer" || track.remix),
        ...(track.performers ?? []).map((person) => ({ name: person.name, role: TRACK_ROLE[person.role] })),
        ...track.authors.music.map((name) => ({ name, role: "Автор музыки" })),
        ...(track.instrumental && track.authors.lyrics.length === 0 ? track.authors.music : track.authors.lyrics).map((name) => ({ name, role: "Автор слов" }))
      ];
      const ai = track.ai ?? "none";
      return {
        fileName: audioFile?.fileName ?? `track-${index + 1}.wav`,
        hasAudio: true,
        audioFile,
        durationSec,
        title: track.title,
        subtitle: track.subtitle ?? "",
        isrc: track.isrc ?? "",
        metadataLanguage: track.instrumental ? "Без слов" : track.language ?? body.language,
        trackPersons: persons,
        copyrightPct: "100",
        relatedRightsPct: "100",
        previewStart: track.previewStart ?? "00:00",
        instantGratification: false,
        focusTrack: track.focus === true,
        versionExplicit: track.explicit === true,
        versionLive: track.live === true,
        versionCover: track.cover === true,
        versionRemix: track.remix === true,
        versionInstrumental: track.instrumental === true,
        versionDrugReference: false,
        aiAssistanceUsed: ai !== "none",
        aiGeneratedFullTrack: ai === "full",
        aiGeneratedMusicOnly: ai === "music",
        aiGeneratedLyricsOnly: ai === "lyrics",
        aiProcessedTrackOnly: ai === "processed",
        lyrics: track.lyrics ?? "",
        ringtoneDurationSec: ""
      };
    })
  );
  if (issues.length) throw new PartnerApiReleaseError(400, "invalid_files", "Файлы релиза не прошли проверку.", issues);

  return {
    cover: cover?.url ?? null,
    coverUpload: cover?.ref ?? null,
    coverMeta: cover?.meta ?? null,
    language: body.language,
    title: body.title,
    subtitle: body.subtitle ?? "",
    genre: body.genre,
    subgenre: body.subgenre ?? "",
    type: body.type,
    releaseKind: null,
    label: body.label || (await getImprintState(userId)).approvedName || "",
    persons: releasePersons,
    upc: body.upc ?? "",
    partnerCode: "",
    rightsYear: String(new Date().getUTCFullYear()),
    preorderDate: body.preorderDate ?? body.releaseDate,
    startDate: body.startDate ?? body.releaseDate,
    releaseDate: body.releaseDate,
    territoryMode: body.territory,
    territoryCountries: [],
    platformMode: "all",
    platforms: [],
    tracks,
    moderatorComment: body.comment ?? "",
    earlyRussiaStart: false,
    realTimeDelivery: false,
    yandexPreReleaseDate: "",
    vkStartDate: "",
    vkStartTime: "00:00",
    vkPreSave: false,
    vkPreSaveDate: "",
    priorityRelease: false,
    ...(body.transfer ? { transfer: { ...body.transfer, keepUntilLive: true } } : {})
  } as ReleaseSubmissionData;
}

// ---------- calling the wizard's handlers on behalf of the partner ----------

async function partnerActor(context: PartnerApiContext) {
  const user = await prisma.user.findUnique({ where: { id: context.partner.userId }, select: { id: true, email: true, name: true } });
  if (!user) throw new PartnerApiReleaseError(403, "partner_disabled", "Аккаунт партнёра не найден.");
  return user;
}

async function callHandler(handler: (request: Request) => Promise<Response>, actor: { id: string; email: string | null; name: string | null }, method: string, body: unknown, headers: Record<string, string> = {}) {
  const request = new Request("http://internal.partner-api/", { method, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const response = await runAsReleaseActor(actor, () => handler(request));
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, data };
}

function handlerIssues(data: Record<string, unknown>): ReleaseValidationIssue[] {
  if (Array.isArray(data.errors)) return data.errors as ReleaseValidationIssue[];
  const message = typeof data.error === "string" ? data.error : typeof data.message === "string" ? data.message : null;
  return message ? [{ code: "rejected", field: "release", message }] : [];
}

async function checkArtist(context: PartnerApiContext, artistId: string | undefined): Promise<string> {
  if (!artistId) return context.partner.userId;
  const member = await getPartnerPlatformMember(prisma, artistId);
  if (!member || member.partnerId !== context.partner.id) throw new PartnerApiReleaseError(400, "invalid", "artistId: такого артиста нет на вашей платформе (см. GET /artists).");
  return artistId;
}

type ApiReleaseRow = { id: string; userId: string; status: string; roles: unknown; title: string };

/** The release must be the partner's own, created through the API. */
async function loadApiRelease(context: PartnerApiContext, releaseId: string): Promise<ApiReleaseRow & { partnerApi: Record<string, unknown> }> {
  if (!/^[0-9a-f-]{36}$/iu.test(releaseId)) throw new PartnerApiReleaseError(404, "not_found", "Релиз не найден.");
  const row = (await prisma.release.findUnique({ where: { id: releaseId }, select: { id: true, userId: true, status: true, roles: true, title: true } })) as ApiReleaseRow | null;
  const roles = (row?.roles && typeof row.roles === "object" ? row.roles : {}) as Record<string, unknown>;
  const partnerApi = (roles.partnerApi && typeof roles.partnerApi === "object" ? roles.partnerApi : null) as Record<string, unknown> | null;
  if (!row || !partnerApi || partnerApi.partnerId !== context.partner.id || row.userId !== context.partner.userId) {
    throw new PartnerApiReleaseError(404, "not_found", "Релиз не найден.");
  }
  return { ...row, partnerApi };
}

function lifecycleOf(roles: unknown): string {
  const value = roles && typeof roles === "object" ? (roles as Record<string, unknown>).lifecycleState : null;
  return typeof value === "string" ? value : "draft";
}

/** A draft or a release our moderation sent back can be changed and sent again. */
function editable(lifecycle: string): boolean {
  return lifecycle === "draft" || lifecycle === "changes_required" || lifecycle === "rejected";
}

// ---------- public operations ----------

function parseBody(body: unknown): PartnerApiReleaseBody {
  const parsed = releaseBodySchema.safeParse(body);
  if (!parsed.success) throw new PartnerApiReleaseError(400, "invalid", "Данные релиза не прошли проверку.", zodIssues(parsed.error));
  return parsed.data;
}

/** POST /releases: a draft. `issues` lists what still blocks sending (empty = ready for POST /releases/:id/send). */
export async function apiCreateRelease(context: PartnerApiContext, body: unknown) {
  const parsed = parseBody(body);
  const artistUserId = await checkArtist(context, parsed.artistId);
  const data = await toSubmissionData(context, parsed);
  const issues = validateReleaseSubmission(data);
  if (context.test) return { release: { id: null, status: "draft", test: true }, issues };
  const actor = await partnerActor(context);
  const saved = await callHandler(draftPost, actor, "POST", { data });
  const releaseId = typeof saved.data.releaseId === "string" ? saved.data.releaseId : null;
  if (saved.status !== 200 || !releaseId) throw new PartnerApiReleaseError(saved.status === 403 ? 403 : 400, "rejected", "Черновик не сохранён.", handlerIssues(saved.data));
  await stampApiDraft(releaseId, { partnerId: context.partner.id, keyId: context.key.keyId, artistUserId, createdAt: new Date().toISOString() });
  return { release: await apiReleaseView(context, releaseId), issues };
}

/** PATCH /releases/:id: replaces the data of a draft (or of a release sent back by moderation). */
export async function apiUpdateRelease(context: PartnerApiContext, releaseId: string, body: unknown) {
  const parsed = parseBody(body);
  const current = await loadApiRelease(context, releaseId);
  if (!editable(lifecycleOf(current.roles))) throw new PartnerApiReleaseError(409, "not_editable", "Релиз уже на модерации или выпущен: менять его нельзя.");
  const artistUserId = await checkArtist(context, parsed.artistId);
  const data = await toSubmissionData(context, parsed);
  const issues = validateReleaseSubmission(data);
  if (context.test) return { release: await apiReleaseView(context, releaseId), issues };
  const actor = await partnerActor(context);
  const saved = await callHandler(draftPatch, actor, "PATCH", { releaseId, data });
  if (saved.status !== 200) throw new PartnerApiReleaseError(saved.status === 403 ? 403 : 400, "rejected", "Черновик не сохранён.", handlerIssues(saved.data));
  await stampApiDraft(releaseId, { ...current.partnerApi, artistUserId, updatedAt: new Date().toISOString() });
  return { release: await apiReleaseView(context, releaseId), issues };
}

async function stampApiDraft(releaseId: string, partnerApi: Record<string, unknown>) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM icecream.release WHERE id = ${releaseId}::uuid FOR UPDATE`;
    const row = await tx.release.findUnique({ where: { id: releaseId }, select: { roles: true } });
    const roles = (row?.roles && typeof row.roles === "object" ? row.roles : {}) as Record<string, unknown>;
    await tx.release.update({ where: { id: releaseId }, data: { roles: { ...roles, partnerApi } as Prisma.InputJsonValue } });
  });
}

/** POST /releases/:id/send: our moderation, exactly as «Отправить» in the cabinet. */
export async function apiSendRelease(context: PartnerApiContext, releaseId: string, idempotencyKey: string | null) {
  const current = await loadApiRelease(context, releaseId);
  if (!editable(lifecycleOf(current.roles))) throw new PartnerApiReleaseError(409, "already_sent", "Релиз уже отправлен на модерацию.");
  const roles = current.roles as Record<string, unknown>;
  const parsed = releaseSubmissionDataSchema.safeParse(roles.submissionData);
  if (!parsed.success) throw new PartnerApiReleaseError(400, "invalid", "Данные черновика повреждены: сохраните его заново через PATCH.");
  const issues = validateReleaseSubmission(parsed.data);
  if (issues.length) throw new PartnerApiReleaseError(400, "not_ready", "Релиз не готов к отправке.", issues);
  if (context.test) return { release: await apiReleaseView(context, releaseId), test: true };

  const key = idempotencyKey && /^[A-Za-z0-9_-]{16,128}$/u.test(idempotencyKey)
    ? idempotencyKey
    : `api_${releaseId.replace(/-/gu, "")}_${createHash("sha256").update(JSON.stringify(parsed.data)).digest("hex").slice(0, 16)}`;
  const actor = await partnerActor(context);
  const sent = await callHandler(submitPost, actor, "POST", { mode: "new", releaseId, data: parsed.data }, { "Idempotency-Key": key });
  if (sent.status !== 200 || sent.data.ok !== true) {
    // 403: the account cannot send now (contract, verification); 400: the release data.
    const blocked = sent.status === 403 || sent.status === 503;
    throw new PartnerApiReleaseError(blocked ? 403 : 400, blocked ? "not_allowed" : "rejected", blocked ? "Аккаунт сейчас не может отправлять релизы." : "Модерация не приняла релиз.", handlerIssues(sent.data));
  }

  const lifetime = (await readPartnerApiSubscription(prisma, context.partner.id)).lifetime;
  const artistUserId = typeof current.partnerApi.artistUserId === "string" ? current.partnerApi.artistUserId : context.partner.userId;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM icecream.release WHERE id = ${releaseId}::uuid FOR UPDATE`;
    const row = await tx.release.findUnique({ where: { id: releaseId }, select: { roles: true } });
    const now = new Date();
    const existing = readPartnerPlatformMark(row?.roles);
    // The commission of the partner's API plan (90% or 95% to him), like a release sent from the cabinet.
    const usage = buildPartnerAccountPaymentUsage({ partnerAccountId: context.partner.id, tier: partnerPlatformCommissionTier(lifetime), usedAt: now });
    const merged = mergeReleaseRolesPaymentUsage(row?.roles, usage);
    const next = withPartnerPlatformMark(merged, {
      partnerId: context.partner.id,
      artistUserId,
      state: "sent",
      priceRub: 0,
      paid: null,
      pendingPayment: null,
      submittedAt: existing?.submittedAt ?? now.toISOString(),
      returnedReason: null,
      returnedAt: null,
      sentAt: now.toISOString(),
      manualClaimAt: null,
      source: "api"
    });
    await tx.release.update({ where: { id: releaseId }, data: { roles: next as Prisma.InputJsonValue } });
  });
  await deliverPartnerWebhookSafe(prisma, { partnerId: context.partner.id, event: "release.sent", data: { releaseId, title: current.title, artistId: artistUserId, source: "api" } });
  return { release: await apiReleaseView(context, releaseId) };
}

// ---------- reading ----------

type ViewRow = { id: string; title: string; performer: string | null; type: string; date: Date; upc: string | null; preview: string | null; roles: unknown; moderatorComment: string | null; rejectReason: string | null };

/** Releases the API created that are not sent yet (drafts), for GET /releases. */
export async function listApiDrafts(partnerId: string, partnerUserId: string) {
  const rows = await prisma.$queryRaw<ViewRow[]>`
    SELECT id::text AS id, title, performer, type::text AS type, date, upc, preview, roles, "moderatorComment", "rejectReason"
    FROM icecream.release
    WHERE "userId" = ${partnerUserId}::uuid AND roles->'partnerApi'->>'partnerId' = ${partnerId} AND NOT (roles ? 'partnerPlatform')
    ORDER BY roles->'partnerApi'->>'createdAt' DESC LIMIT 200`;
  return rows.map(draftView);
}

function draftView(row: ViewRow) {
  const roles = (row.roles && typeof row.roles === "object" ? row.roles : {}) as Record<string, unknown>;
  const partnerApi = (roles.partnerApi ?? {}) as Record<string, unknown>;
  return {
    id: row.id,
    title: row.title,
    performer: row.performer,
    type: row.type,
    releaseDate: row.date.toISOString().slice(0, 10),
    coverUrl: absoluteUrl(normalizeReleaseCoverUrl(row.preview, row.id)),
    status: "draft",
    upc: row.upc,
    smartLink: null,
    artist: { id: typeof partnerApi.artistUserId === "string" ? partnerApi.artistUserId : null },
    createdAt: typeof partnerApi.createdAt === "string" ? partnerApi.createdAt : null
  };
}

/** One API draft with what still blocks sending; sent releases are read through the regular view. */
export async function apiReleaseView(context: PartnerApiContext, releaseId: string) {
  const row = (await prisma.release.findUnique({
    where: { id: releaseId },
    select: { id: true, title: true, performer: true, type: true, date: true, upc: true, preview: true, roles: true, moderatorComment: true, rejectReason: true }
  })) as ViewRow | null;
  if (!row) return null;
  const roles = (row.roles && typeof row.roles === "object" ? row.roles : {}) as Record<string, unknown>;
  const lifecycle = lifecycleOf(roles);
  const parsed = releaseSubmissionDataSchema.safeParse(roles.submissionData);
  const issues = parsed.success ? validateReleaseSubmission(parsed.data) : [];
  const view = draftView(row);
  return {
    ...view,
    status: roles.partnerPlatform ? (lifecycle === "draft" ? "moderation" : lifecycle) : "draft",
    comment: lifecycle === "changes_required" || lifecycle === "rejected" ? row.moderatorComment ?? row.rejectReason ?? null : null,
    issues,
    context: context.test ? "test" : "live"
  };
}

// ---------- codes ----------

/**
 * GET /codes/check?upc=…&isrc=…: whether a code is well formed and already used in our catalogue.
 * Only yes/no: whose release it is stays private. A transfer keeps its codes, so «inUse» on your
 * own release is not a problem; on someone else's release the moderation will stop it.
 */
export async function apiCheckCodes(context: PartnerApiContext, params: URLSearchParams) {
  const upcs = params.getAll("upc").flatMap((value) => value.split(",")).map((value) => value.trim()).filter(Boolean).slice(0, 50);
  const isrcs = params.getAll("isrc").flatMap((value) => value.split(",")).map((value) => value.trim().toUpperCase().replace(/[-\s]/gu, "")).filter(Boolean).slice(0, 50);
  if (!upcs.length && !isrcs.length) throw new PartnerApiReleaseError(400, "invalid", "Передайте upc и/или isrc (до 50 значений через запятую).");
  const ownerId = context.partner.userId;
  const [upcRows, isrcRows] = await Promise.all([
    upcs.length
      ? prisma.release.findMany({ where: { upc: { in: upcs } }, select: { upc: true, userId: true } })
      : Promise.resolve([] as Array<{ upc: string | null; userId: string }>),
    isrcs.length
      ? prisma.track.findMany({ where: { isrc: { in: isrcs } }, select: { isrc: true, release: { select: { userId: true } } } })
      : Promise.resolve([] as Array<{ isrc: string | null; release: { userId: string } | null }>)
  ]);
  const describe = (inUse: Array<{ userId: string | undefined }>) => ({
    inUse: inUse.length > 0,
    yours: inUse.length > 0 && inUse.every((row) => row.userId === ownerId)
  });
  return {
    upc: upcs.map((value) => ({ value, valid: /^\d{12,14}$/u.test(value), ...describe(upcRows.filter((row) => row.upc === value)) })),
    isrc: isrcs.map((value) => ({
      value,
      valid: /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/u.test(value),
      ...describe(isrcRows.filter((row) => row.isrc === value).map((row) => ({ userId: row.release?.userId })))
    }))
  };
}

// ---------- the route glue ----------

export function apiReleaseErrorResponse(error: unknown): Response | null {
  if (!(error instanceof PartnerApiReleaseError)) return null;
  return Response.json(
    { error: { code: error.code, message: error.message, ...(error.issues.length ? { issues: error.issues } : {}) } },
    { status: error.status, headers: { "Cache-Control": "no-store" } }
  );
}

export async function isApiDraft(context: PartnerApiContext, releaseId: string): Promise<boolean> {
  try {
    await loadApiRelease(context, releaseId);
    return true;
  } catch {
    return false;
  }
}

import { randomUUID } from "node:crypto";
import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { canonicalAudioContentType } from "./audio-content-type";
import { sniffArtistSocialMedia } from "./media-signature";
import { MAX_PROJECT_FILE_BYTES } from "./partner-project-schema";
import { getConfiguredS3Client, getStorageBucketCandidates } from "./s3";

export const PARTNER_PROJECT_UPLOAD_TTL_SECONDS = 10 * 60;
const DOWNLOAD_TTL_SECONDS = 5 * 60;
const SNIFF_BYTES = 4096;
const STAGING_ROOT = "project-staging";
const PROJECT_ROOT = "project-files";
const RELEASE_ROOT = "release-masters";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;

const fileTypes = {
  wav: { contentType: "audio/wav", kind: "audio" },
  flac: { contentType: "audio/flac", kind: "audio" },
  mp3: { contentType: "audio/mpeg", kind: "audio" },
  zip: { contentType: "application/zip", kind: "archive" },
  jpg: { contentType: "image/jpeg", kind: "image" },
  jpeg: { contentType: "image/jpeg", kind: "image" },
  png: { contentType: "image/png", kind: "image" },
  webp: { contentType: "image/webp", kind: "image" },
  gif: { contentType: "image/gif", kind: "image" },
  pdf: { contentType: "application/pdf", kind: "document" }
} as const;

type FileExtension = keyof typeof fileTypes;
type FileKind = (typeof fileTypes)[FileExtension]["kind"];
type FileInput = { fileName: string; sizeBytes: number; contentType?: string };
type UploadInput = FileInput & { projectId: string; fileId: string };
type DownloadInput = { key: string; fileName: string; inline?: boolean };
type Client = NonNullable<ReturnType<typeof getConfiguredS3Client>>;

export class PartnerProjectStorageError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "PartnerProjectStorageError";
  }
}

/** Whether the private bucket for project files is set up; without it projects work without uploads. */
export function partnerProjectStorageReady(): boolean {
  try {
    privateStorage();
    return true;
  } catch {
    return false;
  }
}

function privateStorage() {
  const bucket = process.env.PARTNER_PROJECT_STORAGE_BUCKET?.trim();
  const client = getConfiguredS3Client({ requestChecksumCalculation: "WHEN_REQUIRED" });
  if (!client || !bucket || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u.test(bucket) ||
      getStorageBucketCandidates().includes(bucket)) {
    throw new PartnerProjectStorageError(503, "Приватное хранилище проектов недоступно.");
  }
  return { bucket, client };
}

function extensionOf(fileName: string): FileExtension {
  const dot = fileName.lastIndexOf(".");
  const extension = fileName.slice(dot + 1).toLowerCase();
  if (dot <= 0 || !Object.hasOwn(fileTypes, extension)) {
    throw new PartnerProjectStorageError(415, "Этот формат файлов не поддерживается.");
  }
  return extension as FileExtension;
}

function cleanFileName(value: string) {
  const fileName = value.normalize("NFC").trim();
  if (!fileName || fileName.length > 180 || /[\p{C}\\/]/u.test(fileName)) {
    throw new PartnerProjectStorageError(400, "Проверьте имя файла.");
  }
  return fileName;
}

function canonicalType(value: string) {
  const mime = canonicalAudioContentType(value);
  if (mime === "audio/x-wav") return "audio/wav";
  if (mime === "application/x-zip-compressed") return "application/zip";
  if (mime === "image/jpg") return "image/jpeg";
  return mime;
}

export function getPartnerProjectUploadSpec(input: FileInput) {
  const fileName = cleanFileName(input.fileName);
  const extension = extensionOf(fileName);
  const { contentType, kind } = fileTypes[extension];
  const claimed = canonicalType(input.contentType ?? "");
  if (claimed && claimed !== "application/octet-stream" && claimed !== contentType) {
    throw new PartnerProjectStorageError(415, "Тип файла не соответствует его расширению.");
  }
  if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > MAX_PROJECT_FILE_BYTES) {
    throw new PartnerProjectStorageError(413, "Допустимый размер файла — до 200 МБ.");
  }
  return { fileName, sizeBytes: input.sizeBytes, contentType, kind };
}

function assertScope(id: string) {
  if (!UUID.test(id)) throw new PartnerProjectStorageError(400, "Некорректный идентификатор файла.");
}

function stagingKey(projectId: string, fileId: string, extension: FileExtension) {
  assertScope(projectId);
  assertScope(fileId);
  return `${STAGING_ROOT}/${projectId}/${fileId}.${extension}`;
}

function scopedKey(key: string, root: string, id: string, staged = false) {
  assertScope(id);
  const prefix = `${root}/${id}/`;
  if (!key.startsWith(prefix)) throw new PartnerProjectStorageError(404, "Файл не найден.");
  const name = key.slice(prefix.length);
  const extension = extensionOf(name);
  const stem = name.slice(0, -extension.length - 1);
  const parts = staged ? [stem] : [stem.slice(0, 36), stem.slice(37)];
  if (parts.some((part) => !UUID.test(part)) || (!staged && stem[36] !== "-")) {
    throw new PartnerProjectStorageError(404, "Файл не найден.");
  }
  return { extension, ...fileTypes[extension] };
}

function classifyStorageError(error: unknown): never {
  if (error instanceof PartnerProjectStorageError) throw error;
  const serviceError = error as { name?: string; $metadata?: { httpStatusCode?: number } } | undefined;
  const status = serviceError?.$metadata?.httpStatusCode;
  if (status === 404 && serviceError?.name !== "NoSuchBucket") {
    throw new PartnerProjectStorageError(404, "Файл не найден в хранилище.");
  }
  if (status === 409 || status === 412) {
    throw new PartnerProjectStorageError(409, "Файл изменился. Повторите загрузку.");
  }
  throw new PartnerProjectStorageError(503, "Приватное хранилище проектов недоступно.");
}

export async function createPartnerProjectUpload(input: UploadInput) {
  const spec = getPartnerProjectUploadSpec(input);
  const key = stagingKey(input.projectId, input.fileId, extensionOf(spec.fileName));
  const { client, bucket } = privateStorage();
  const expiresAt = new Date(Date.now() + PARTNER_PROJECT_UPLOAD_TTL_SECONDS * 1000);
  try {
    const url = await getSignedUrl(client, new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: spec.contentType,
      ContentLength: spec.sizeBytes
    }), {
      expiresIn: PARTNER_PROJECT_UPLOAD_TTL_SECONDS,
      signableHeaders: new Set(["content-type", "content-length"])
    });
    // The browser adds the signed Content-Length from the Blob automatically.
    return { ...spec, key, url, method: "PUT" as const, headers: { "Content-Type": spec.contentType }, expiresAt };
  } catch (error) {
    classifyStorageError(error);
  }
}

function beginsWith(bytes: Uint8Array, magic: readonly number[]) {
  return magic.every((byte, position) => bytes[position] === byte);
}

function matchesHeader(bytes: Uint8Array, contentType: string) {
  if (contentType === "audio/flac") return beginsWith(bytes, [0x66, 0x4c, 0x61, 0x43]);
  if (contentType === "application/pdf") return beginsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]);
  if (contentType === "application/zip") {
    return beginsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || beginsWith(bytes, [0x50, 0x4b, 0x05, 0x06]);
  }
  return sniffArtistSocialMedia(bytes)?.mimeType === contentType;
}

async function validatedObject(input: {
  client: Client;
  bucket: string;
  key: string;
  sizeBytes?: number;
  contentType: string;
  maxBytes?: number;
}) {
  const { client, bucket, key, sizeBytes, contentType, maxBytes = MAX_PROJECT_FILE_BYTES } = input;
  const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  const length = head.ContentLength;
  if (!length || length > maxBytes || (sizeBytes != null && length !== sizeBytes)) {
    throw new PartnerProjectStorageError(422, "Размер загруженного файла отличается от заявленного.");
  }
  if (!head.ETag) throw new PartnerProjectStorageError(503, "Хранилище не подтвердило версию файла.");
  if (canonicalType(head.ContentType ?? "") !== contentType || head.ContentEncoding) {
    throw new PartnerProjectStorageError(415, "Тип загруженного файла не поддерживается.");
  }

  const bytesToRead = Math.min(length, SNIFF_BYTES);
  const end = bytesToRead - 1;
  const part = await client.send(new GetObjectCommand({
    Bucket: bucket,
    Key: key,
    Range: `bytes=0-${end}`,
    IfMatch: head.ETag,
    VersionId: head.VersionId
  }));
  const reader = part.Body?.transformToWebStream().getReader();
  if (!reader) throw new PartnerProjectStorageError(503, "Не удалось проверить содержимое файла.");

  const bytes = new Uint8Array(bytesToRead);
  try {
    if (part.ContentLength !== bytesToRead || part.ContentRange !== `bytes 0-${end}/${length}` || part.ETag !== head.ETag) {
      throw new PartnerProjectStorageError(503, "Хранилище не подтвердило содержимое файла.");
    }
    let position = 0;
    while (position < bytes.length) {
      const chunk = await reader.read();
      if (chunk.done || position + chunk.value.byteLength > bytes.length) {
        throw new PartnerProjectStorageError(503, "Хранилище вернуло неполные данные проверки.");
      }
      bytes.set(chunk.value, position);
      position += chunk.value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  if (!matchesHeader(bytes, contentType)) {
    throw new PartnerProjectStorageError(415, "Содержимое файла не соответствует заявленному формату.");
  }
  return { etag: head.ETag, versionId: head.VersionId, sizeBytes: length };
}

async function copyObject(input: {
  client: Client;
  bucket: string;
  source: string;
  destination: string;
  etag: string;
  versionId?: string;
  contentType: string;
}) {
  const { client, bucket, source, destination, etag, versionId, contentType } = input;
  const sourcePath = `${bucket}/${source.split("/").map(encodeURIComponent).join("/")}`;
  const version = versionId ? `?versionId=${encodeURIComponent(versionId)}` : "";
  await client.send(new CopyObjectCommand({
    Bucket: bucket,
    Key: destination,
    CopySource: sourcePath + version,
    CopySourceIfMatch: etag,
    IfNoneMatch: "*",
    ContentType: contentType,
    ContentDisposition: "attachment",
    CacheControl: "private, no-store",
    MetadataDirective: "REPLACE",
    TaggingDirective: "REPLACE"
  }));
}

export async function finalizePartnerProjectUpload(input: UploadInput & { key: string; expiresAt: Date }) {
  const spec = getPartnerProjectUploadSpec(input);
  const extension = extensionOf(spec.fileName);
  const source = stagingKey(input.projectId, input.fileId, extension);
  if (source !== input.key) throw new PartnerProjectStorageError(404, "Файл проекта не найден.");
  if (!Number.isFinite(input.expiresAt.getTime()) || input.expiresAt.getTime() <= Date.now()) {
    throw new PartnerProjectStorageError(409, "Срок ссылки истёк. Начните загрузку заново.");
  }

  const { client, bucket } = privateStorage();
  const key = `${PROJECT_ROOT}/${input.projectId}/${input.fileId}-${randomUUID()}.${extension}`;
  try {
    const object = await validatedObject({ client, bucket, key: source, ...spec });
    await copyObject({ client, bucket, source, destination: key, ...object, contentType: spec.contentType });
    return { ...spec, key };
  } catch (error) {
    classifyStorageError(error);
  }
}

function safeDisposition(fileName: string, mode: "inline" | "attachment") {
  const ascii = fileName.replace(/[^a-z0-9 ._-]/giu, "_");
  const encoded = encodeURIComponent(fileName).replace(/['()*]/gu, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${mode}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

async function signDownload(input: DownloadInput, format: { extension: FileExtension; kind: FileKind; contentType: string }) {
  const fileName = cleanFileName(input.fileName);
  if (extensionOf(fileName) !== format.extension) {
    throw new PartnerProjectStorageError(404, "Файл не найден.");
  }

  const { client, bucket } = privateStorage();
  const expiresAt = new Date(Date.now() + DOWNLOAD_TTL_SECONDS * 1000);
  const inline = input.inline && ["audio", "image"].includes(format.kind);
  try {
    const url = await getSignedUrl(client, new GetObjectCommand({
      Bucket: bucket,
      Key: input.key,
      ResponseContentType: format.contentType,
      ResponseContentDisposition: safeDisposition(fileName, inline ? "inline" : "attachment"),
      ResponseCacheControl: "private, no-store"
    }), { expiresIn: DOWNLOAD_TTL_SECONDS });
    return { url, expiresAt };
  } catch (error) {
    classifyStorageError(error);
  }
}

export function signPartnerProjectDownload(input: DownloadInput & { projectId: string }) {
  return signDownload(input, scopedKey(input.key, PROJECT_ROOT, input.projectId));
}

export async function deletePartnerProjectUpload({ projectId, key }: { projectId: string; key: string }) {
  scopedKey(key, STAGING_ROOT, projectId, true);
  return removeScopedObject(key);
}

export async function removePartnerProjectFile({ projectId, key }: { projectId: string; key: string }) {
  scopedKey(key, PROJECT_ROOT, projectId);
  return removeScopedObject(key);
}

async function removeScopedObject(key: string) {
  const { client, bucket } = privateStorage();
  try {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  } catch (error) {
    classifyStorageError(error);
  }
}

export async function copyPartnerProjectMasterForRelease(input: {
  projectId: string;
  key: string;
  releaseId: string;
  fileName: string;
}) {
  const { extension, contentType } = scopedKey(input.key, PROJECT_ROOT, input.projectId);
  if (extensionOf(cleanFileName(input.fileName)) !== extension || (extension !== "wav" && extension !== "flac")) {
    throw new PartnerProjectStorageError(415, "Для дистрибуции требуется мастер WAV или FLAC.");
  }
  assertScope(input.releaseId);
  const { client, bucket } = privateStorage();
  const key = `${RELEASE_ROOT}/${input.releaseId}/${input.releaseId}-${randomUUID()}.${extension}`;
  try {
    const object = await validatedObject({ client, bucket, key: input.key, contentType });
    await copyObject({ client, bucket, source: input.key, destination: key, ...object, contentType });
    return { key, contentType, sizeBytes: object.sizeBytes };
  } catch (error) {
    classifyStorageError(error);
  }
}

export function signPartnerReleaseMasterDownload(input: DownloadInput & { releaseId: string }) {
  return signDownload(input, scopedKey(input.key, RELEASE_ROOT, input.releaseId));
}

export async function partnerReleaseMasterExists({ releaseId, key }: { releaseId: string; key: string }) {
  const { contentType } = scopedKey(key, RELEASE_ROOT, releaseId);
  const { client, bucket } = privateStorage();
  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return Boolean(head.ContentLength && head.ETag && head.ContentType === contentType);
  } catch (error) {
    const serviceError = error as { name?: string; $metadata?: { httpStatusCode?: number } } | undefined;
    if (serviceError?.$metadata?.httpStatusCode === 404 && serviceError.name !== "NoSuchBucket") return false;
    classifyStorageError(error);
  }
}

export async function removePartnerReleaseMaster({ releaseId, key }: { releaseId: string; key: string }) {
  scopedKey(key, RELEASE_ROOT, releaseId);
  return removeScopedObject(key);
}

/* Beat files of the partner's mini beat store: a preview that plays on the showcase and the files a buyer downloads. */
const BEAT_STAGING_ROOT = "beat-staging";
const BEAT_ROOT = "beat-files";
export const MAX_BEAT_FILE_BYTES = 500 * 1024 * 1024;

export async function createBeatUpload(input: { beatId: string; fileId: string; extension: "mp3" | "wav" | "zip"; sizeBytes: number }) {
  assertScope(input.beatId);
  assertScope(input.fileId);
  const { contentType } = fileTypes[input.extension];
  const key = `${BEAT_STAGING_ROOT}/${input.beatId}/${input.fileId}.${input.extension}`;
  const { client, bucket } = privateStorage();
  try {
    const url = await getSignedUrl(client, new PutObjectCommand({
      Bucket: bucket, Key: key, ContentType: contentType, ContentLength: input.sizeBytes
    }), { expiresIn: PARTNER_PROJECT_UPLOAD_TTL_SECONDS, signableHeaders: new Set(["content-type", "content-length"]) });
    return { key, url, headers: { "Content-Type": contentType } };
  } catch (error) {
    classifyStorageError(error);
  }
}

export async function finalizeBeatUpload(input: { beatId: string; fileId: string; extension: "mp3" | "wav" | "zip"; sizeBytes: number }) {
  assertScope(input.beatId);
  assertScope(input.fileId);
  const { contentType } = fileTypes[input.extension];
  const source = `${BEAT_STAGING_ROOT}/${input.beatId}/${input.fileId}.${input.extension}`;
  const key = `${BEAT_ROOT}/${input.beatId}/${input.fileId}-${randomUUID()}.${input.extension}`;
  const { client, bucket } = privateStorage();
  try {
    const object = await validatedObject({ client, bucket, key: source, sizeBytes: input.sizeBytes, contentType, maxBytes: MAX_BEAT_FILE_BYTES });
    await copyObject({ client, bucket, source, destination: key, ...object, contentType });
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: source })).catch(() => undefined);
    return { key, sizeBytes: object.sizeBytes };
  } catch (error) {
    classifyStorageError(error);
  }
}

/** A link for a few minutes: our routes sign a fresh one on every press, so a shared link soon stops working. */
export function signBeatDownload(input: { beatId: string; key: string; fileName: string; inline?: boolean }) {
  return signDownload(input, scopedKey(input.key, BEAT_ROOT, input.beatId));
}

export function removeBeatFile({ beatId, key }: { beatId: string; key: string }) {
  scopedKey(key, BEAT_ROOT, beatId);
  return removeScopedObject(key);
}

/* ───────── Final masters sent in Partner Connect chats ───────── */

const CONNECT_ROOT = "connect-masters";
/** Telegram takes documents up to 50 MB, VK up to 200 MB: a master never comes bigger. */
const MAX_CONNECT_MASTER_BYTES = 200 * 1024 * 1024;

/** Whether a file sent in a chat can become a release master: WAV or FLAC only. */
export function connectMasterExtension(fileName: string): "wav" | "flac" | null {
  const extension = fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase();
  return fileName.includes(".") && (extension === "wav" || extension === "flac") ? extension : null;
}

/**
 * A copy of the final master a studio sends to the client through its bot. The bytes pass to the
 * messenger as before; this copy lets the approved master go straight into a release draft.
 */
export async function storeConnectMaster(input: { orderId: string; fileName: string; sizeBytes: number; body: ReadableStream<Uint8Array> }) {
  const extension = connectMasterExtension(input.fileName);
  if (!extension) throw new PartnerProjectStorageError(415, "Для дистрибуции требуется мастер WAV или FLAC.");
  if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > MAX_CONNECT_MASTER_BYTES) {
    throw new PartnerProjectStorageError(413, "Мастер слишком большой.");
  }
  assertScope(input.orderId);
  const { client, bucket } = privateStorage();
  const contentType = fileTypes[extension].contentType;
  const key = `${CONNECT_ROOT}/${input.orderId}/${input.orderId}-${randomUUID()}.${extension}`;
  const { Readable } = await import("node:stream");
  try {
    await client.send(new PutObjectCommand({
      Bucket: bucket, Key: key, ContentType: contentType, ContentLength: input.sizeBytes,
      ContentDisposition: "attachment", CacheControl: "private, no-store",
      Body: Readable.fromWeb(input.body as import("node:stream/web").ReadableStream<Uint8Array>)
    }));
    await validatedObject({ client, bucket, key, sizeBytes: input.sizeBytes, contentType, maxBytes: MAX_CONNECT_MASTER_BYTES });
    return { key, contentType, sizeBytes: input.sizeBytes };
  } catch (error) {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
    classifyStorageError(error);
  }
}

export async function copyConnectMasterForRelease(input: { orderId: string; key: string; releaseId: string }) {
  const { extension, contentType } = scopedKey(input.key, CONNECT_ROOT, input.orderId);
  assertScope(input.releaseId);
  const { client, bucket } = privateStorage();
  const key = `${RELEASE_ROOT}/${input.releaseId}/${input.releaseId}-${randomUUID()}.${extension}`;
  try {
    const object = await validatedObject({ client, bucket, key: input.key, contentType, maxBytes: MAX_CONNECT_MASTER_BYTES });
    await copyObject({ client, bucket, source: input.key, destination: key, ...object, contentType });
    return { key, contentType, sizeBytes: object.sizeBytes };
  } catch (error) {
    classifyStorageError(error);
  }
}

export async function removeConnectMaster({ orderId, key }: { orderId: string; key: string }) {
  scopedKey(key, CONNECT_ROOT, orderId);
  return removeScopedObject(key);
}

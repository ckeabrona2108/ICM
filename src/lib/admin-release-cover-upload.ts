import path from "node:path";

import {
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";

import { resolveRenderableStoredFileUrl } from "@/lib/s3";

const CONTRACTS_BUCKET = "contracts";
const MAX_COVER_UPLOAD_BYTES = 15 * 1024 * 1024;
const ALLOWED_IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const ALLOWED_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function readStringEnv(...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

function readBooleanEnv(key: string, defaultValue: boolean): boolean {
  const raw = process.env[key];
  if (typeof raw !== "string") return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return defaultValue;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return defaultValue;
}

function toEndpointUrl(rawValue: string | undefined): string | undefined {
  if (!rawValue) return undefined;
  if (rawValue.startsWith("http://") || rawValue.startsWith("https://")) return rawValue;
  const useSsl = readBooleanEnv("S3_USE_SSL", true);
  return `${useSsl ? "https" : "http"}://${rawValue}`;
}

function encodePathSegments(value: string): string {
  return value.split("/").map(encodeURIComponent).join("/");
}

function buildS3Client(): S3Client {
  const endpoint = toEndpointUrl(readStringEnv("S3_ENDPOINT", "MINIO_ENDPOINT", "S3_HOST"));
  const region = readStringEnv("S3_REGION", "AWS_REGION") ?? "ru";
  const accessKeyId = readStringEnv(
    "S3_ACCESS_KEY_ID",
    "S3_ACCESS_KEY",
    "MINIO_ACCESS_KEY",
    "MINIO_ROOT_USER"
  );
  const secretAccessKey = readStringEnv(
    "S3_SECRET_ACCESS_KEY",
    "S3_SECRET_KEY",
    "MINIO_SECRET_KEY",
    "MINIO_ROOT_PASSWORD"
  );

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error("S3 credentials are missing. Check S3_HOST, S3_ACCESS_KEY and S3_SECRET_KEY.");
  }

  return new S3Client({
    region,
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey }
  });
}

function normalizeExtension(fileName: string): string | null {
  const extension = path.extname(fileName).trim().toLowerCase();
  return ALLOWED_IMAGE_EXTENSIONS.has(extension) ? extension : null;
}

async function verifyContractsBucket(client: S3Client): Promise<void> {
  await client.send(new HeadBucketCommand({ Bucket: CONTRACTS_BUCKET }));
}

export function validateAdminReleaseCoverFile(file: File): { extension: string } {
  if (!file.name?.trim()) {
    throw new Error("Файл не выбран.");
  }
  if (file.size <= 0) {
    throw new Error("Файл не выбран.");
  }
  if (file.size > MAX_COVER_UPLOAD_BYTES) {
    throw new Error("Файл слишком большой. Максимум 15 MB.");
  }

  const extension = normalizeExtension(file.name);
  if (!extension) {
    throw new Error("Разрешены только .jpg, .jpeg, .png, .webp, .gif.");
  }

  const contentType = file.type.trim().toLowerCase();
  if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
    throw new Error("Неверный формат изображения.");
  }

  return { extension };
}

export async function uploadAdminReleaseCover(input: {
  releaseId: string;
  file: File;
}): Promise<{ bucket: string; key: string; previewUrl: string }> {
  const client = buildS3Client();
  await verifyContractsBucket(client);

  const { extension } = validateAdminReleaseCoverFile(input.file);
  const key = `previews/${input.releaseId}.${extension.replace(/^\./u, "")}`;
  const body = Buffer.from(await input.file.arrayBuffer());

  await client.send(
    new PutObjectCommand({
      Bucket: CONTRACTS_BUCKET,
      Key: key,
      Body: body,
      ContentType: input.file.type
    })
  );

  // Verify the stored object directly. Calling the application's own HTTP
  // preview route is unreliable behind Docker/OpenResty and can report a
  // false failure even after S3 accepted the upload.
  try {
    await client.send(
      new HeadObjectCommand({
        Bucket: CONTRACTS_BUCKET,
        Key: key
      })
    );
  } catch {
    throw new Error("Не удалось подтвердить загрузку обложки в хранилище.");
  }

  const previewUrl =
    resolveRenderableStoredFileUrl({ storageKey: key }) ?? `/api/uploads/object/${encodePathSegments(key)}`;

  return {
    bucket: CONTRACTS_BUCKET,
    key,
    previewUrl
  };
}

const MAX_PARTNER_LOGO_BYTES = 3 * 1024 * 1024;

/** A partner's logo from the admin "Партнёры" page: stored next to covers, served by the same route. */
/** A partner's logo (3 MB) or cabinet background picture (8 MB), stored like admin previews. */
export async function uploadPartnerLogo(
  file: File,
  kind: "logo" | "cover" | "studio" = "logo"
): Promise<{ key: string; url: string }> {
  if (kind === "logo" && file.size > MAX_PARTNER_LOGO_BYTES) throw new Error("Логотип слишком большой. Максимум 3 MB.");
  if (kind !== "logo" && file.size > MAX_PARTNER_LOGO_BYTES * 8 / 3) throw new Error("Фон слишком большой. Максимум 8 MB.");
  const { extension } = validateAdminReleaseCoverFile(file);
  const client = buildS3Client();
  await verifyContractsBucket(client);
  const key = `previews/partner-${kind}-${crypto.randomUUID()}.${extension.replace(/^\./u, "")}`;
  await client.send(
    new PutObjectCommand({
      Bucket: CONTRACTS_BUCKET,
      Key: key,
      Body: Buffer.from(await file.arrayBuffer()),
      ContentType: file.type
    })
  );
  const url = resolveRenderableStoredFileUrl({ storageKey: key }) ?? `/api/uploads/object/${encodePathSegments(key)}`;
  return { key, url };
}

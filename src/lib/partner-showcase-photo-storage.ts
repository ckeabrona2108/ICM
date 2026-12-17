import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { readImageDimensions } from "@/lib/image-dimensions";
import { sniffArtistSocialMedia } from "@/lib/media-signature";
import { MAX_SHOWCASE_PHOTO_BYTES, SHOWCASE_PHOTO_MAX_SIDE, showcasePhotoPath } from "@/lib/partner-showcase-photo";
import { streamStoredObject, uploadObjectToStorage } from "@/lib/s3";

const extensions = new Map([
  ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]
]);
const localDirectory = (() => {
  const root = process.env.E2E_STORAGE_ROOT;
  const database = process.env.SOCIAL_TEST_DATABASE_URL;
  if (
    process.env.E2E_DISPOSABLE_STORAGE !== "1" || process.env.E2E_DISPOSABLE_DATABASE !== "1" ||
    !root || !path.isAbsolute(root) || path.basename(root) !== "storage-e2e" ||
    !database || database !== process.env.DATABASE_URL
  ) return null;
  const address = new URL(database);
  return ["127.0.0.1", "localhost"].includes(address.hostname) && address.pathname.startsWith("/icm_social_test_")
    ? root : null;
})();

export async function readShowcasePhotoUpload(request: Request) {
  const contentType = request.headers.get("content-type");
  const extension = contentType ? extensions.get(contentType) : undefined;
  if (!contentType || !extension || !request.body) {
    return { status: 415, error: "Выберите фотографию JPEG, PNG или WebP." } as const;
  }
  const limitError = { status: 413, error: "Фото превышает допустимый размер 2 МиБ." } as const;
  if (Number(request.headers.get("content-length")) > MAX_SHOWCASE_PHOTO_BYTES) return limitError;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      length += next.value.length;
      if (length > MAX_SHOWCASE_PHOTO_BYTES) {
        await reader.cancel();
        return limitError;
      }
      chunks.push(next.value);
    }
  } catch {
    return { status: 400, error: "Не удалось получить фотографию." } as const;
  } finally {
    reader.releaseLock();
  }

  const body = Buffer.concat(chunks, length);
  const actualImage = sniffArtistSocialMedia(body);
  const dimensions = readImageDimensions(body);
  if (!actualImage || actualImage.mimeType !== contentType || !dimensions || !dimensions.width || !dimensions.height) {
    return { status: 415, error: "Файл не является подходящей фотографией." } as const;
  }
  if (Math.max(dimensions.width, dimensions.height) > SHOWCASE_PHOTO_MAX_SIDE) {
    return { status: 422, error: "Уменьшите фотографию до 1920 пикселей по длинной стороне." } as const;
  }
  return { body, contentType, extension };
}

function storageKey(partnerId: string, fileName: string) {
  return `partner-showcase-media/${partnerId}/${fileName}`;
}

export async function saveShowcasePhoto(partnerId: string, image: { body: Buffer; extension: string; contentType: string }) {
  const digest = createHash("sha256").update(image.body).digest("hex");
  const fileName = `${digest}.${image.extension}`;
  const key = storageKey(partnerId, fileName);
  if (localDirectory) {
    const file = path.join(localDirectory, key);
    await mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, image.body);
      await rename(temporary, file);
    } finally {
      await rm(temporary, { force: true });
    }
  } else {
    await uploadObjectToStorage({ key, body: image.body, contentType: image.contentType });
  }
  return showcasePhotoPath(partnerId, fileName);
}

export async function getShowcasePhoto(partnerId: string, fileName: string) {
  const key = storageKey(partnerId, fileName);
  const contentType = fileName.endsWith(".jpg") ? "image/jpeg" : fileName.endsWith(".png") ? "image/png" : "image/webp";
  if (localDirectory) {
    const body = await readFile(path.join(localDirectory, key)).catch(() => null);
    return body ? { body: new Uint8Array(body), contentType } : null;
  }
  const remote = await streamStoredObject({ key });
  return remote ? { body: remote.body, contentType } : null;
}

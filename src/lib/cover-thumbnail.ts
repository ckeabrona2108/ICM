import { createHash, randomUUID } from "crypto";
import { mkdir, readFile, rename, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";

import sharp from "sharp";

import type { CoverThumbWidth } from "@/lib/cover-thumb-url";

const MAX_SOURCE_BYTES = 40 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 120_000_000;
/** Decoding a large cover takes memory: the rest wait their turn. */
const MAX_PARALLEL = 2;

export type CoverSource = { body: ReadableStream<Uint8Array>; contentLength: number | null };

// The copies are kept on disk, so sharp's own memory cache would only hold large decoded covers.
sharp.cache(false);
sharp.concurrency(1);

let running = 0;
const waiting: Array<() => void> = [];

async function withSlot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  else running += 1;
  try {
    return await work();
  } finally {
    // The slot passes straight to the next in line, or is freed.
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

async function readLimited(source: CoverSource): Promise<Buffer> {
  const reader = source.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if ((source.contentLength ?? 0) > MAX_SOURCE_BYTES) throw new Error("COVER_TOO_LARGE");
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks);
      size += value.byteLength;
      if (size > MAX_SOURCE_BYTES) throw new Error("COVER_TOO_LARGE");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  }
}

export async function renderCoverThumbnail(bytes: Uint8Array, width: CoverThumbWidth): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: MAX_SOURCE_PIXELS })
    .rotate()
    .resize({ width, height: width, fit: "outside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
}

const inFlight = new Map<string, Promise<Buffer | null>>();

/**
 * The small copy of a cover, made once and kept on the server's disk; a new container makes it again.
 * File names carry the upload time, so one key always means one picture. Null: the cover is missing.
 */
export async function getCoverThumbnail(input: {
  key: string;
  width: CoverThumbWidth;
  load: (key: string) => Promise<CoverSource | null>;
  cacheDir?: string;
}): Promise<Buffer | null> {
  const dir = input.cacheDir ?? path.join(tmpdir(), "icm-cover-thumbs");
  const file = path.join(dir, `${createHash("sha256").update(input.key).digest("hex")}-${input.width}.webp`);
  const cached = await readFile(file).catch(() => null);
  if (cached) return cached;

  const pending = inFlight.get(file);
  if (pending) return pending;

  const job = withSlot(async () => {
    const source = await input.load(input.key);
    if (!source) return null;
    const image = await renderCoverThumbnail(await readLimited(source), input.width);
    // A full or read-only disk must not cost the visitor the picture.
    const draft = `${file}.${randomUUID()}.tmp`;
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(draft, image);
      await rename(draft, file);
    } catch {
      await rm(draft, { force: true }).catch(() => undefined);
    }
    return image;
  }).finally(() => inFlight.delete(file));
  inFlight.set(file, job);
  return job;
}

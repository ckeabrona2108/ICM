import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import sharp from "sharp";

import { coverThumbUrl, isCoverThumbKey, parseCoverThumbWidth } from "@/lib/cover-thumb-url";
import { getCoverThumbnail } from "@/lib/cover-thumbnail";

const noise = (size: number) =>
  sharp({ create: { width: size, height: size, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 40 } } })
    .png()
    .toBuffer();

const source = (bytes: Uint8Array) => ({ body: new Blob([new Uint8Array(bytes)]).stream(), contentLength: bytes.byteLength });

async function withCacheDir(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), "icm-thumb-test-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("only our public covers get a small copy", () => {
  assert.equal(coverThumbUrl("/api/uploads/object/previews/u/1-cover.JPG"), "/api/uploads/thumb/previews/u/1-cover.JPG?w=256");
  assert.equal(coverThumbUrl("/api/uploads/object/covers/a.png", 640), "/api/uploads/thumb/covers/a.png?w=640");
  for (const src of [
    "https://avatars.yandex.net/a.jpg",
    "/brand/logo.png",
    "blob:https://x/1",
    "/api/uploads/object/private/u/a.png",
    "/api/uploads/object/previews/u/a.wav",
    "/api/uploads/object/previews/a.png?v=2"
  ]) {
    assert.equal(coverThumbUrl(src), src);
  }
  assert.equal(isCoverThumbKey("contracts/a.png"), false);
  assert.equal(parseCoverThumbWidth(null), 256);
  assert.equal(parseCoverThumbWidth("640"), 640);
  assert.equal(parseCoverThumbWidth("5000"), null);
});

test("the copy is small, made once and then read from disk", async () => {
  await withCacheDir(async (dir) => {
    const original = await noise(1500);
    let loads = 0;
    const input = {
      key: "previews/u/a.png",
      width: 256 as const,
      cacheDir: dir,
      load: async () => {
        loads += 1;
        return source(original);
      }
    };
    const [first, second] = await Promise.all([getCoverThumbnail(input), getCoverThumbnail(input)]);
    const third = await getCoverThumbnail(input);
    assert.equal(loads, 1);
    assert.deepEqual(first, second);
    assert.deepEqual(first, third);
    const meta = await sharp(first!).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ["webp", 256, 256]);
    assert.ok(first!.byteLength < original.byteLength / 20);
    assert.equal((await readdir(dir)).length, 1);
  });
});

test("a missing cover gives nothing and a broken one fails without blocking the next", async () => {
  await withCacheDir(async (dir) => {
    const base = { width: 256 as const, cacheDir: dir };
    assert.equal(await getCoverThumbnail({ ...base, key: "previews/none.png", load: async () => null }), null);
    const bad = source(new TextEncoder().encode("not a picture"));
    const results = await Promise.allSettled(
      [1, 2, 3, 4].map((n) => getCoverThumbnail({ ...base, key: `previews/bad${n}.png`, load: async () => (n === 1 ? bad : source(new Uint8Array([n]))) }))
    );
    assert.ok(results.every((item) => item.status === "rejected"));
    await assert.rejects(
      getCoverThumbnail({ ...base, key: "previews/huge.png", load: async () => ({ ...source(new Uint8Array([1])), contentLength: 90 * 1024 * 1024 }) }),
      /COVER_TOO_LARGE/u
    );
    const good = await noise(300);
    assert.ok(await getCoverThumbnail({ ...base, key: "previews/good.png", load: async () => source(good) }));
    assert.equal((await readdir(dir)).length, 1);
  });
});

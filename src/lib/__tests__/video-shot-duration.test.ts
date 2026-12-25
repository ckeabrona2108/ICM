import assert from "node:assert/strict";
import test from "node:test";

import { checkVideoShotDuration, checkVideoShotFileLength, readVideoDurationSeconds } from "@/lib/video-shot-duration";

function box(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length, 0);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
}

function movie(seconds: number, options: { long?: boolean; moovFirst?: boolean } = {}): Blob {
  const body = Buffer.alloc(options.long ? 32 : 20);
  if (options.long) {
    body.writeUInt8(1, 0);
    body.writeUInt32BE(1000, 20);
    body.writeBigUInt64BE(BigInt(Math.round(seconds * 1000)), 24);
  } else {
    body.writeUInt32BE(1000, 12);
    body.writeUInt32BE(Math.round(seconds * 1000), 16);
  }
  const moov = box("moov", Buffer.concat([box("free", Buffer.alloc(4)), box("mvhd", body)]));
  const mdat = box("mdat", Buffer.alloc(5000));
  const parts = options.moovFirst ? [moov, mdat] : [mdat, moov];
  return new Blob([new Uint8Array(Buffer.concat([box("ftyp", Buffer.alloc(8)), ...parts]))]);
}

test("the length is read from the file header wherever it sits", async () => {
  assert.equal(await readVideoDurationSeconds(movie(12.5)), 12.5);
  assert.equal(await readVideoDurationSeconds(movie(12.5, { moovFirst: true })), 12.5);
  assert.equal(await readVideoDurationSeconds(movie(7, { long: true })), 7);
});

test("5–20 seconds pass, with a frame of slack; shorter and longer are refused with the reason", async () => {
  for (const seconds of [4.95, 5, 8, 20, 20.05]) assert.equal(checkVideoShotDuration(seconds), null);
  assert.equal(await checkVideoShotFileLength(movie(3)), "Видео слишком короткое: 3,0 сек. Нужно от 5 до 20 секунд.");
  assert.equal(await checkVideoShotFileLength(movie(61.4)), "Видео слишком длинное: 61,4 сек. Нужно от 5 до 20 секунд.");
});

test("a file with no readable length is left to the admin", async () => {
  assert.equal(await checkVideoShotFileLength(new Blob(["not a video at all, just text"])), null);
  assert.equal(await checkVideoShotFileLength(new Blob([])), null);
  assert.equal(await checkVideoShotFileLength(movie(0)), null);
});

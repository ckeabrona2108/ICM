import assert from "node:assert/strict";
import test from "node:test";

import { readAudioInfo, readImageSize } from "@/lib/partner-api-media";

function wav(seconds: number, rate = 44100, channels = 2): Uint8Array {
  const dataBytes = seconds * rate * channels * 2;
  const buffer = Buffer.alloc(44);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVEfmt ", 8, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * channels * 2, 28);
  buffer.writeUInt16LE(channels * 2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);
  return new Uint8Array(buffer);
}

test("a WAV header gives the track length", () => {
  assert.deepEqual(readAudioInfo(wav(185), null), { durationSec: 185, contentType: "audio/wav" });
});

test("a WAV with an unknown data length is measured by the file size", () => {
  const bytes = wav(10);
  new DataView(bytes.buffer).setUint32(40, 0xffffffff, true);
  assert.equal(readAudioInfo(bytes, 44 + 10 * 44100 * 4)?.durationSec, 10);
});

test("a FLAC STREAMINFO gives the track length", () => {
  const bytes = new Uint8Array(42);
  bytes.set([0x66, 0x4c, 0x61, 0x43], 0);
  // 48 000 Hz, 96 000 samples = 2 s.
  const base = 8;
  bytes[base + 10] = 48000 >> 12;
  bytes[base + 11] = (48000 >> 4) & 0xff;
  bytes[base + 12] = (48000 & 0x0f) << 4;
  new DataView(bytes.buffer).setUint32(base + 14, 96000);
  assert.deepEqual(readAudioInfo(bytes, null), { durationSec: 2, contentType: "audio/flac" });
});

test("an MP3 is not taken for a track", () => {
  assert.equal(readAudioInfo(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0, 0]), 1000), null);
});

test("PNG and JPEG covers are measured", () => {
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  new DataView(png.buffer).setUint32(16, 3000);
  new DataView(png.buffer).setUint32(20, 3000);
  assert.deepEqual(readImageSize(png), { width: 3000, height: 3000, mimeType: "image/png" });

  // SOI, an APP0 segment, then SOF0 with 1400×1600.
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x06, 0x40, 0x05, 0x78, 0x03, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(readImageSize(jpeg), { width: 1400, height: 1600, mimeType: "image/jpeg" });
});

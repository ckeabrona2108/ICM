import assert from "node:assert/strict";
import test from "node:test";

import { readAudioDurationSec } from "@/lib/audio-file-duration";

function wav(options: { seconds: number; before?: number; size?: number; magic?: string }) {
  const bytes = 44_100 * 4 * options.seconds;
  const extra = options.before ? 8 + options.before + (options.before % 2) : 0;
  const buffer = Buffer.alloc(44 + extra + bytes);
  buffer.write(options.magic ?? "RIFF", 0);
  buffer.write("WAVE", 8);
  let at = 12;
  if (options.before) { buffer.write("LIST", at); buffer.writeUInt32LE(options.before, at + 4); at += extra; }
  buffer.write("fmt ", at); buffer.writeUInt32LE(16, at + 4); buffer.writeUInt32LE(44_100, at + 12); buffer.writeUInt32LE(44_100 * 4, at + 16);
  buffer.write("data", at + 24); buffer.writeUInt32LE(options.size ?? bytes, at + 28);
  return new Blob([buffer]);
}

test("WAV length: plain, with editor blocks before the sound, and without a known size", async () => {
  assert.equal(await readAudioDurationSec(wav({ seconds: 3 })), 3);
  assert.equal(await readAudioDurationSec(wav({ seconds: 2, before: 5001 })), 2);
  assert.equal(await readAudioDurationSec(wav({ seconds: 2, size: 0 })), 2);
  assert.equal(await readAudioDurationSec(wav({ seconds: 2, size: 0xffffffff, magic: "RF64" })), 2);
});

test("FLAC length comes from its first block; anything else has no answer", async () => {
  const flac = Buffer.alloc(42);
  flac.write("fLaC", 0);
  flac.writeUInt8(34, 7);
  flac.writeUInt32BE(((44_100 << 12) | (1 << 9) | (15 << 4)) >>> 0, 18);
  flac.writeUInt32BE(44_100 * 185, 22);
  assert.equal(await readAudioDurationSec(new Blob([flac])), 185);
  assert.equal(await readAudioDurationSec(new Blob([Buffer.from("not a sound at all")])), null);
  assert.equal(await readAudioDurationSec(new Blob([])), null);
});

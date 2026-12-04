// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";

import { formatTokenRub, getAiTokenTopup } from "@/lib/ai-studio";
import { buildAiStudioPrompt } from "@/lib/ai-studio-presets";
import { getSubscriptionTokenPeriod } from "@/lib/ai-token-service";

test("top-up of any sum from 500 ₽ with bonus tiers", () => {
  assert.equal(getAiTokenTopup(499), null);
  assert.equal(getAiTokenTopup(100_001), null);
  assert.deepEqual(getAiTokenTopup(500), { rub: 500, baseTokens: 1000, bonusPercent: 0, bonusTokens: 0, totalTokens: 1000 });
  assert.equal(getAiTokenTopup(1000)?.totalTokens, 2100);
  assert.equal(getAiTokenTopup(2500)?.totalTokens, 5500);
  assert.equal(getAiTokenTopup(5000)?.totalTokens, 11500);
  assert.equal(getAiTokenTopup(10000)?.totalTokens, 24000);
});

test("token prices read in rubles", () => {
  assert.equal(formatTokenRub(30), "≈ 15 ₽");
  assert.equal(formatTokenRub(3), "≈ 1,5 ₽");
  assert.equal(formatTokenRub(2500).replace(/\s/gu, " "), "≈ 1 250 ₽");
});

test("subscription month runs back from the end date", () => {
  const expiresAt = new Date("2027-06-10T12:00:00Z");
  const period = getSubscriptionTokenPeriod(expiresAt, new Date("2026-12-04T10:00:00Z"));
  assert.equal(period.start.toISOString(), "2026-11-10T12:00:00.000Z");
  assert.equal(period.end.toISOString(), "2026-12-10T12:00:00.000Z");
  assert.equal(period.key, "2026-11-10");
  // An open-ended grant runs by calendar month.
  const open = getSubscriptionTokenPeriod(null, new Date("2026-12-04T10:00:00Z"));
  assert.equal(open.key, "2026-12-01");
  // Month ends clamp (31st → 28th/30th).
  const clamp = getSubscriptionTokenPeriod(new Date("2027-03-31T00:00:00Z"), new Date("2027-02-15T00:00:00Z"));
  assert.equal(clamp.start.toISOString(), "2027-01-31T00:00:00.000Z");
  assert.equal(clamp.end.toISOString(), "2027-02-28T00:00:00.000Z");
});

test("presets and @-references build the model prompt", () => {
  assert.equal(
    buildAiStudioPrompt({ prompt: "@фото1 в куртке @фото2", styleId: "phonk", effectId: "vhs", referenceCount: 2 }),
    "(reference image 1) в куртке (reference image 2). phonk aesthetic, dark drift night, purple and red neon, gritty memphis vibe, VHS tape look, scanlines, chromatic aberration, tracking noise"
  );
  assert.equal(buildAiStudioPrompt({ prompt: "@фото3", referenceCount: 1 }), "@фото3");
  assert.equal(buildAiStudioPrompt({ prompt: "кот" }), "кот");
});

test("songs: own lyrics like Suno, real prices per model", async () => {
  const { buildStudioModelInput, normalizeSongLyrics, songTokenCost } = await import("@/lib/ai-studio-fal-models");
  assert.equal(normalizeSongLyrics("[Куплет 1] Первая строка\nвторая\n\n\n[Припев]\nла-ла"), "[verse]\nПервая строка\nвторая\n\n[chorus]\nла-ла");

  const lyricsParams = { Mode: "lyrics", Style: "phonk, 808", Voice: "female", Length: "120" };
  const mureka = buildStudioModelInput({ modelId: "mureka/v9.5/generate/song", prompt: "[Куплет]\nПривет", parameters: lyricsParams });
  assert.deepEqual(mureka?.input, { lyrics: "[verse]\nПривет", prompt: "phonk, 808, female vocals", gender: "female", duration: 120 });
  assert.equal(songTokenCost("mureka/v9.5/generate/song", lyricsParams), 150);
  // Mureka writing its own words costs $0.50.
  assert.equal(songTokenCost("mureka/v9.5/generate/song", { Style: "pop" }), 500);

  const minimax = buildStudioModelInput({ modelId: "minimax/music-3", prompt: "[Припев]\nОй", parameters: lyricsParams });
  assert.deepEqual(minimax?.input, { prompt: "phonk, 808, female vocals", lyrics: "[chorus]\nОй", duration: 120 });
  assert.equal(songTokenCost("minimax/music-3", lyricsParams), 240);
  assert.equal(songTokenCost("minimax/music-3", {}), 120);

  assert.equal(songTokenCost("elevenlabs/music/v2.5", { Length: "180" }), 1800);
  assert.equal(songTokenCost("google/lyria-3.5", lyricsParams), 100);
  const lyria = buildStudioModelInput({ modelId: "google/lyria-3.5", prompt: "[Куплет]\nЗима", parameters: lyricsParams });
  assert.equal(lyria?.input.prompt, "phonk, 808, female vocals. about 2 minutes long. Lyrics:\n[verse]\nЗима");
});

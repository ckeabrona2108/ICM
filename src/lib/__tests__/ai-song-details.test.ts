// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";

import { buildSongTitle, buildSongView, lyricSectionsToText, readModelLyricSections, splitOwnLyrics } from "@/lib/ai-song-details";
import { songTokenCost, stemsTokenCost } from "@/lib/ai-studio-fal-models";

test("own lyrics split into sections and give a title from the chorus", () => {
  const sections = splitOwnLyrics("[Куплет 1]\nХолодный город\nтёмный двор\n\n[Припев]\nЛёд на шее, свет в глазах\nне догонишь");
  assert.deepEqual(sections.map((section) => section.label), ["Куплет 1", "Припев"]);
  assert.equal(buildSongTitle({ sections, prompt: "", style: "trap" }), "Лёд на шее, свет в глазах");
  assert.equal(lyricSectionsToText(sections).split("\n")[0], "[Куплет 1]");
});

test("model lyrics with timings in seconds become milliseconds", () => {
  const output = {
    lyrics_sections: [
      { section_type: "verse", lines: [{ text: "First line", start: 1.5, end: 4 }] },
      { section_type: "chorus", lines: [{ text: "Hook line", start: 20, end: 24 }] }
    ]
  };
  const sections = readModelLyricSections(output, 150_000);
  assert.equal(sections[1].label, "Припев");
  assert.equal(sections[0].lines[0].startMs, 1500);
  assert.equal(sections[1].lines[0].endMs, 24_000);
});

test("model lyrics already in milliseconds stay as they are", () => {
  const sections = readModelLyricSections({ lyrics_sections: [{ section_type: "verse", lines: [{ text: "x", start: 1500, end: 4000 }] }] }, 150_000);
  assert.equal(sections[0].lines[0].startMs, 1500);
});

test("song view: stored title wins, cover and stems point to our file route", () => {
  const view = buildSongView({
    id: "11111111-2222-3333-4444-555555555555",
    prompt: "dark trap about winter",
    parameters: { Style: "trap", song: { title: "Зима", coverStorageKey: "k", stems: { vocals: "a", drums: "b" }, durationMs: 120_000 } },
    stemsTokenCost
  });
  assert.equal(view.title, "Зима");
  assert.equal(view.coverUrl, "/api/ai/generations/11111111-2222-3333-4444-555555555555/file?part=cover");
  assert.deepEqual(view.stems.map((stem) => stem.label), ["Вокал", "Барабаны"]);
  // 120 s × $0.0007 = $0.084 → 84 × 0.5 = 42 → 45 tokens.
  assert.equal(view.stemsTokens, 45);
});

test("every song includes its cover: +5 tokens", () => {
  assert.equal(songTokenCost("google/lyria-3.5", {}), 55);
});

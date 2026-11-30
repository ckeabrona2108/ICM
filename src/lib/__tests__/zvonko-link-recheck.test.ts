import assert from "node:assert/strict";
import test from "node:test";

import { hasAllPrimaryPlatformLinks, zvonkoRecheckUntil, type ZvonkoLinkState } from "@/lib/zvonko-link-service";

const state = (addedAt: string): ZvonkoLinkState => ({
  url: "https://zvonko.link/2D3ECB6",
  code: "2D3ECB6",
  addedAt,
  checkedAt: null,
  platforms: [],
  error: null,
  announcedAt: null
});

const roles = (links: Record<string, { url?: string | null; status?: string }>) => ({
  smartLink: { platformLinks: Object.fromEntries(Object.entries(links).map(([code, item]) => [code, { code, ...item }])) }
});

test("a link added before the release is read until a week after the release date", () => {
  const until = zvonkoRecheckUntil(state("2026-11-20T10:00:00.000Z"), new Date("2026-12-05T00:00:00.000Z"));
  assert.equal(until.toISOString(), "2026-12-11T21:00:00.000Z"); // 12.12 00:00 MSK
});

test("a link added after the release date gets its own week", () => {
  const until = zvonkoRecheckUntil(state("2026-11-30T09:00:00.000Z"), new Date("2026-10-01T00:00:00.000Z"));
  assert.equal(until.toISOString(), "2026-12-07T09:00:00.000Z");
});

test("main stores filled or hidden stop the nightly reads", () => {
  const full = {
    yandex_music: { url: "https://music.yandex.ru/album/1", status: "live" },
    vk_music: { url: "https://music.vk.com/link/a", status: "live" },
    zvuk_wink_music: { url: "https://zvuk.com/release/1", status: "live" },
    spotify: { url: null, status: "hidden" },
    apple_music: { url: "https://music.apple.com/ru/album/1", status: "live" }
  };
  assert.equal(hasAllPrimaryPlatformLinks(roles(full)), true);
  assert.equal(hasAllPrimaryPlatformLinks(roles({ ...full, vk_music: { url: null, status: "live" } })), false);
  assert.equal(hasAllPrimaryPlatformLinks({}), false);
});

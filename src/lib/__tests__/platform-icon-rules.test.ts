import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import { platformIconFor } from "@/lib/platform-icon-rules";

test("names as distributors write them get the right icon", () => {
  const logos: Array<[string, string]> = [
    ["Яндекс.Музыка", "yandex_music"], ["UMA (Музыка)", "vk_music"], ["Apple Music", "apple_music"], ["iTunes", "itunes"], ["Youtube Music", "youtube_music"],
    ["Zvuk", "zvuk_wink_music"], ["Звук", "zvuk_wink_music"], ["MTC Music", "mts_music"], ["МТС Музыка", "mts_music"], ["КИОН Музыка", "mts_music"], ["Amazon", "amazon_music"],
    ["TIDAL", "tidal"], ["Saavn", "jiosaavn"], ["Line", "line_music_rythm"], ["Netease Cloud Music", "netease"], ["TikTok", "tiktok"], ["Одноклассники", "odnoklassniki"]
  ];
  const tiles = readFileSync("src/components/smart-link/platform-icon.tsx", "utf8");
  for (const [name, logo] of logos) {
    assert.deepEqual(platformIconFor(name), { logo }, name);
    assert.ok(tiles.includes(`case "${logo}"`), logo);
  }
  for (const name of ["Вконтакте", "UMA (Клипы)", "UMA (Видео)"]) assert.deepEqual(platformIconFor(name), { image: "vk-music.webp" }, name);
  assert.ok(existsSync("public/landing/platforms/vk-music.webp") && existsSync("public/landing/platforms/shazam-user.png"));
  assert.deepEqual(platformIconFor("Youtube"), { drawn: "youtube" });
  assert.deepEqual(platformIconFor("Яндекс.Шедеврум"), { drawn: "yandex" });
  assert.ok("sign" in platformIconFor("Иная дистрибуция (стриминг)"));
  assert.ok("sign" in platformIconFor("Совсем новая площадка"));
});

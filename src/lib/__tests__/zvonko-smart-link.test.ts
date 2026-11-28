import assert from "node:assert/strict";
import test from "node:test";

import { parseZvonkoLinkUrl, parseZvonkoSmartLinkHtml } from "@/lib/zvonko-smart-link";

function page(pageProps: unknown): string {
  const data = { props: { pageProps }, page: "/[code]", query: { code: "2D3ECB6" } };
  return `<html><body><div id="__next">Loading...</div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></body></html>`;
}

const link = (name: string, url: string, hide = false) => ({ service: { name }, link: url, is_hide: hide });

test("parseZvonkoLinkUrl accepts zvonko.link codes only", () => {
  assert.deepEqual(parseZvonkoLinkUrl("https://zvonko.link/2D3ECB6"), { url: "https://zvonko.link/2D3ECB6", code: "2D3ECB6" });
  assert.deepEqual(parseZvonkoLinkUrl(" zvonko.link/2D3ECB6/ "), { url: "https://zvonko.link/2D3ECB6", code: "2D3ECB6" });
  assert.deepEqual(parseZvonkoLinkUrl("https://www.zvonko.link/2D3ECB6?utm=1"), { url: "https://zvonko.link/2D3ECB6", code: "2D3ECB6" });
  assert.equal(parseZvonkoLinkUrl("https://evil.example/2D3ECB6"), null);
  assert.equal(parseZvonkoLinkUrl("https://zvonko.link/"), null);
  assert.equal(parseZvonkoLinkUrl("https://zvonko.link/a/b"), null);
  assert.equal(parseZvonkoLinkUrl(""), null);
});

test("parseZvonkoSmartLinkHtml maps store links to our platforms", () => {
  const parsed = parseZvonkoSmartLinkHtml(
    page({
      album: { name: "Аня - моя звезда", artist_name: "Amigos", release_date: "2026-11-28", upc: "5064136002395" },
      smartLink: { code: "2D3ECB6" },
      links: [
        link("Яндекс Музыка", "https://music.yandex.ru/album/45202991"),
        link("VK Музыка", "https://music.vk.com/link/juPsE"),
        link("КИОН Музыка", "https://music.mts.ru/album/45202991"),
        link("Звук", "https://zvuk.com/release/54149399"),
        link("Spotify", "https://open.spotify.com/album/0yBRRZYc9s1I1cBA3X5Ytj"),
        link("Wink Музыка", "https://music.wink.ru/release/54149399"),
        link("Apple Music", "https://music.apple.com/ru/album/1", true),
        link("Мусор", "javascript:alert(1)")
      ]
    })
  );
  assert.ok(parsed);
  assert.equal(parsed.upc, "5064136002395");
  assert.equal(parsed.title, "Аня - моя звезда");
  assert.equal(parsed.artist, "Amigos");
  assert.equal(parsed.releaseDate, "2026-11-28");
  assert.equal(parsed.code, "2D3ECB6");
  assert.deepEqual(parsed.links, {
    yandex_music: "https://music.yandex.ru/album/45202991",
    vk_music: "https://music.vk.com/link/juPsE",
    mts_music: "https://music.mts.ru/album/45202991",
    zvuk_wink_music: "https://zvuk.com/release/54149399",
    spotify: "https://open.spotify.com/album/0yBRRZYc9s1I1cBA3X5Ytj"
  });
});

test("parseZvonkoSmartLinkHtml returns null for pages it cannot read", () => {
  assert.equal(parseZvonkoSmartLinkHtml("<html>404</html>"), null);
  assert.equal(parseZvonkoSmartLinkHtml('<script id="__NEXT_DATA__">{broken</script>'), null);
  const empty = parseZvonkoSmartLinkHtml(page({ album: { upc: "123" }, links: [] }));
  assert.deepEqual(empty?.links, {});
  assert.equal(empty?.upc, null);
});

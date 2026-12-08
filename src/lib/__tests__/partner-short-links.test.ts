import assert from "node:assert/strict";
import test from "node:test";

import {
  generateShortCode,
  normalizePartnerLinks,
  normalizePartnerLinkUrl,
  normalizeShortCode,
  partnerShortUrl,
  SHORT_CODE_ALPHABET
} from "../partner-short-links";

test("short codes: 6 characters from the alphabet, no 0/O/1/I", () => {
  for (let index = 0; index < 200; index += 1) {
    const code = generateShortCode();
    assert.equal(code.length, 6);
    assert.ok([...code].every((char) => SHORT_CODE_ALPHABET.includes(char)), code);
  }
  assert.ok(!/[01OI]/u.test(SHORT_CODE_ALPHABET));
  assert.equal(generateShortCode(() => 0), "222222");
});

test("short codes: lowercase is accepted, anything else is not a code", () => {
  assert.equal(normalizeShortCode("7k2d9q"), "7K2D9Q");
  assert.equal(normalizeShortCode(" 7K2D9Q "), "7K2D9Q");
  assert.equal(normalizeShortCode("studio"), null);
  assert.equal(normalizeShortCode("7K2D9"), null);
  assert.equal(normalizeShortCode("7K2D9Q1"), null);
  assert.equal(normalizeShortCode("7K2D0Q"), null);
  assert.equal(normalizeShortCode(null), null);
  assert.equal(partnerShortUrl("slattrecords", "7K2D9Q"), "https://slattrecords.icecreammusic.net/7K2D9Q");
});

test("label links: scheme added, junk dropped, unknown kinds ignored", () => {
  assert.equal(normalizePartnerLinkUrl("t.me/label"), "https://t.me/label");
  assert.equal(normalizePartnerLinkUrl("javascript:alert(1)"), null);
  assert.equal(normalizePartnerLinkUrl("label"), null);
  assert.equal(normalizePartnerLinkUrl(""), null);
  assert.deepEqual(
    normalizePartnerLinks({ site: "label.ru", vk: "  ", telegram: "https://t.me/x", evil: "https://evil.ru" }),
    { site: "https://label.ru/", telegram: "https://t.me/x" }
  );
  assert.deepEqual(normalizePartnerLinks(null), {});
});

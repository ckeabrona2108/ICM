import assert from "node:assert/strict";
import { test } from "node:test";

import { initialLicense, licensePrice } from "@/components/partner-showcase/showcase-license-picker";
import { isAudioFile } from "@/lib/partner-embed";
import { showcaseKind } from "@/lib/partner-showcase-kind";
import { portfolioSchema, profileSchema } from "@/lib/partner-showcase-schema";

const profile = {
  slug: "northline", brandName: "Northline", summary: "Биты и сведение", specialties: ["Битмейкер"],
  logoUrl: "", coverUrl: "", backgroundUrl: ""
};

test("the page leads with what the partner sells", () => {
  assert.equal(showcaseKind(["Битмейкер"]), "beat");
  assert.equal(showcaseKind(["Битмейкер", "Студия звукозаписи"]), "studio");
  assert.equal(showcaseKind(["Инженер сведения и мастеринга"]), "studio");
  assert.equal(showcaseKind(["Дизайнер обложек"]), "design");
  assert.equal(showcaseKind(["Музыкальный лейбл"]), "label");
  assert.equal(showcaseKind(["Специалист по музыкальному продвижению"]), "other");
});

test("old showcases without licences or a team still read", () => {
  const parsed = profileSchema.parse(profile);
  assert.equal(parsed.licenses, undefined);
  assert.equal(parsed.team, undefined);
});

test("licences and the team are checked", () => {
  const parsed = profileSchema.parse({
    ...profile,
    licenses: [{ title: "WAV лицензия", amount: 1500, rent: true }],
    team: [{ name: "Олег Северов", role: "Звукоинженер", experience: "стаж 3 года" }]
  });
  assert.equal(parsed.licenses?.[0].note, "");
  assert.equal(parsed.team?.[0].photoUrl, "");
  assert.equal(profileSchema.safeParse({ ...profile, licenses: [{ title: "", amount: 1 }] }).success, false);
  assert.equal(profileSchema.safeParse({ ...profile, licenses: [{ title: "MP3", amount: -1 }] }).success, false);
  assert.equal(profileSchema.safeParse({ ...profile, licenses: Array(7).fill({ title: "MP3", amount: 1 }) }).success, false);
  assert.equal(profileSchema.safeParse({ ...profile, team: [{ name: "Ника", photoUrl: "http://example.com/a.jpg" }] }).success, false);
});

test("a beat for sale and a mix with its «до» version", () => {
  const work = { title: "Night Drive", url: "https://soundcloud.com/northline/night-drive", kind: "audio", rightsConfirmed: true };
  assert.equal(portfolioSchema.parse({ ...work, forSale: true }).forSale, true);
  assert.equal(portfolioSchema.parse({ ...work, beforeUrl: "https://soundcloud.com/northline/raw" }).beforeUrl, "https://soundcloud.com/northline/raw");
  assert.equal(portfolioSchema.safeParse({ ...work, beforeUrl: "javascript:alert(1)" }).success, false);
  assert.equal(portfolioSchema.safeParse({ ...work, beforeUrl: "http://example.com/a.mp3" }).success, false);
});

test("«Арендовать» opens on a rent licence, «Купить» on the others", () => {
  const licenses = [
    { title: "MP3", note: "", amount: 1000, rent: true },
    { title: "WAV", note: "", amount: 1500, rent: true },
    { title: "Эксклюзив", note: "", amount: 12000, rent: false }
  ];
  assert.equal(initialLicense(licenses, "rent"), 0);
  assert.equal(initialLicense(licenses, "buy"), 2);
  assert.equal(initialLicense(licenses.slice(0, 2), "buy"), 0);
  assert.equal(licensePrice(12000).replace(/\s/gu, " "), "12 000 ₽");
  assert.equal(licensePrice(0), "Бесплатно");
});

test("only audio files play in the page's own player", () => {
  assert.equal(isAudioFile("https://cdn.example.com/beat.mp3"), true);
  assert.equal(isAudioFile("https://cdn.example.com/beat.WAV?x=1"), true);
  assert.equal(isAudioFile("http://cdn.example.com/beat.mp3"), false);
  assert.equal(isAudioFile("https://soundcloud.com/northline/night-drive"), false);
});

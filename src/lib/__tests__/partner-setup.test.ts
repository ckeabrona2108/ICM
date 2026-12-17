import assert from "node:assert/strict";
import test from "node:test";

import { profileSchema, serviceSchema } from "@/lib/partner-showcase-schema";
import { buildSetupProfile, buildSetupService, setupSchema, suggestBio, suggestSummary, telegramLink, templatesFor } from "@/lib/partner-setup";

const answers = setupSchema.parse({
  brandName: "Northline Studio",
  city: "Санкт-Петербург",
  workMode: "hybrid",
  specialties: ["Студия звукозаписи", "Инженер сведения и мастеринга"],
  genres: ["Рэп"],
  services: [
    { id: "mixing", title: "Сведение трека", priceType: "fixed", amount: 4500, turnaround: "3 дня", revisions: 2 },
    { id: "custom-1", title: "Своя услуга", priceType: "fixed", amount: null }
  ],
  summary: "Запись и сведение",
  telegram: "@northline_studio",
  email: "hello@northline.example.test"
});

test("telegram handles and links become one https link", () => {
  assert.equal(telegramLink("@north_line"), "https://t.me/north_line");
  assert.equal(telegramLink("t.me/north_line"), "https://t.me/north_line");
  assert.equal(telegramLink("https://t.me/north_line/"), "https://t.me/north_line");
  assert.equal(telegramLink("not a nick!"), "");
});

test("services follow the chosen specialties without repeats", () => {
  const ids = templatesFor(["Инженер сведения и мастеринга", "Студия звукозаписи", "Инженер сведения и мастеринга"]).map(({ id }) => id);
  assert.deepEqual(ids, ["mixing", "mastering", "vocal-recording", "studio-rent"]);
  assert.match(suggestSummary(["Инженер сведения и мастеринга"], "Москва"), /^Сведение и мастеринг для артистов · Москва$/u);
});

test("a service without a price becomes a price on request", () => {
  assert.equal(answers.services[1].priceType, "quote");
  assert.equal(answers.services[1].amount, null);
});

test("the answers make a profile and services the showcase accepts", () => {
  const profile = buildSetupProfile(answers, { slug: "northline", prior: null, accountEmail: null });
  assert.ok(profileSchema.safeParse(profile).success);
  assert.deepEqual(profile.contacts, ["https://t.me/northline_studio", "hello@northline.example.test"]);
  for (const [index, service] of answers.services.entries()) {
    assert.ok(serviceSchema.safeParse(buildSetupService(service, index, answers.workMode)).success);
  }
});

test("a second pass keeps the address and photos the draft already had", () => {
  const prior = buildSetupProfile(answers, { slug: "northline", prior: null, accountEmail: null });
  const withPhotos = { ...prior, slug: "northline-old", logoUrl: "https://example.test/logo.jpg", photos: ["https://example.test/a.jpg"] };
  const again = buildSetupProfile(answers, { slug: "northline", prior: withPhotos, accountEmail: null });
  assert.equal(again.slug, "northline-old");
  assert.equal(again.logoUrl, "https://example.test/logo.jpg");
  assert.deepEqual(again.photos, ["https://example.test/a.jpg"]);
});

test("suggestions describe work without generic role labels or made-up facts", () => {
  const bio = suggestBio({ ...answers, specialties: ["Другой специалист", "Студия звукозаписи"], artistsPerMonth: "11–30" });
  assert.match(bio, /запись/u);
  assert.doesNotMatch(bio, /11–30/u);
  assert.doesNotMatch(bio, /другой специалист|лет/iu);
  assert.equal(suggestSummary(["Другой специалист"], ""), "Музыкальные услуги для артистов");
});

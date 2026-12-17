import assert from "node:assert/strict";
import test from "node:test";

import { portfolioEmbed } from "@/lib/partner-embed";
import { buildSetupProfile, setupSchema } from "@/lib/partner-setup";
import { partnerDetailsDraftSchema, partnerDetailsSchema, profileSchema } from "@/lib/partner-showcase-schema";
import { defaultWeek, inPartnerWeek, scheduleSchema } from "@/lib/partner-week";

const work = { title: "Трек", kind: "platform", url: "https://music.example/track", rightsConfirmed: true, featured: true };
test("setup keeps incomplete works private and bounds favorites separately from total works", () => {
  const draft = { portfolio: [{ ...work, title: "", url: "", rightsConfirmed: false }] };
  assert.ok(partnerDetailsDraftSchema.safeParse(draft).success);
  assert.ok(!partnerDetailsSchema.safeParse(draft).success);
  const portfolio = Array.from({ length: 60 }, (_, i) => ({ ...work, url: work.url + i, featured: i < 10 }));
  assert.ok(partnerDetailsSchema.safeParse({ portfolio }).success);
  portfolio[10].featured = true;
  assert.ok(!partnerDetailsSchema.safeParse({ portfolio }).success);
  assert.ok(!partnerDetailsSchema.safeParse({ portfolio: [work, work] }).success);
  assert.ok(!partnerDetailsSchema.safeParse({ portfolio: [{ ...work, rightsConfirmed: false }] }).success);
  for (const url of ["http://cloud.example", "javascript:alert(1)", "https://name:password@cloud.test"]) {
    assert.ok(!partnerDetailsSchema.safeParse({ portfolio: [{ ...work, url }] }).success);
  }
});

test("players only receive allowlisted public identifiers and strip tracking parameters", () => {
  assert.equal(portfolioEmbed("https://youtu.be/abcd1234ABC?t=5"), "https://www.youtube.com/embed/abcd1234ABC");
  assert.equal(portfolioEmbed("https://www.youtube.com/watch?v=abcd1234ABC&x=y"), "https://www.youtube.com/embed/abcd1234ABC");
  assert.equal(portfolioEmbed("https://open.spotify.com/track/1a2b3c4d5e6f7g8h9i0j12"), "https://open.spotify.com/embed/track/1a2b3c4d5e6f7g8h9i0j12");
  assert.equal(portfolioEmbed("https://soundcloud.com/artist/song?token=x"), "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Fsong");
  for (const url of ["https://soundcloud.com.example/name/song", "https://youtu.be:7777/abcd1234ABC", "https://youtube.com/watch?v=javascript", "https://cloud.example/storage", "javascript:alert(1)"]) {
    assert.equal(portfolioEmbed(url), null);
  }
});

test("partner local time follows DST, weekends and half-open workdays", () => {
  const week = { ...defaultWeek(), timezone: "Europe/Madrid" };
  assert.ok(inPartnerWeek(week, new Date("2026-07-06T08:00:00Z")));
  assert.ok(!inPartnerWeek(week, new Date("2026-07-06T17:00:00Z")));
  assert.ok(!inPartnerWeek(week, new Date("2026-01-05T08:00:00Z")));
  assert.ok(!inPartnerWeek(week, new Date("2026-07-05T11:00:00Z")));
  assert.ok(!scheduleSchema.safeParse({ ...week, timezone: "Invalid/Zone" }).success);
  week.days[1] = { start: "20:00", end: "08:00" };
  assert.ok(!scheduleSchema.safeParse(week).success);
});

test("public profile retains approved fields across setup and never copies survey or work data", () => {
  const answers = setupSchema.parse({
    brandName: "Studio", specialties: ["Студия звукозаписи"], workMode: "offline", summary: "Запись",
    details: { accent: "#08795f", studio: { rooms: 3, format: "Вокал" }, schedule: defaultWeek(), portfolio: [work] },
    survey: { team: "private answer", years: "10 лет" }, submitForReview: false
  });
  const params = { slug: "hello", prior: null, accountEmail: null };
  const draft = profileSchema.parse(buildSetupProfile(answers, params));
  assert.equal(answers.submitForReview, false);
  assert.equal(draft.studioDetails?.rooms, 3);
  assert.equal(draft.accent, "#08795f");
  assert.ok(!profileSchema.safeParse({ ...draft, accent: "url(https://example.test/)" }).success);
  assert.doesNotMatch(JSON.stringify(draft), /private answer|10 лет|music.example/u);
  const next = buildSetupProfile({ ...answers, details: undefined }, { ...params, prior: draft });
  assert.equal(next.accent, draft.accent);
  assert.deepEqual(next.schedule, draft.schedule);
  assert.deepEqual(next.studioDetails, draft.studioDetails);
});

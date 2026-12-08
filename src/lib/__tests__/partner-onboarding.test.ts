import assert from "node:assert/strict";
import test from "node:test";

import { describeOnboarding, normalizeOnboarding, PartnerOnboardingError } from "../partner-onboarding";

const now = new Date("2026-12-08T10:00:00Z");

test("the welcome keeps the label name and only known answers", () => {
  const value = normalizeOnboarding(
    { brandName: "  Night   Shift ", wantsApi: "yes", releasesPerMonth: "10–20", artistsPerMonth: "сто" },
    { currentBrandName: "Old", now }
  );
  assert.equal(value.brandName, "Night Shift");
  assert.equal(value.wantsApi, "yes");
  assert.equal(value.releasesPerMonth, "10–20");
  assert.equal(value.artistsPerMonth, null);
  assert.equal(value.completedAt, now.toISOString());
  assert.equal(describeOnboarding(value), "API: да, нужно · релизов в месяц: 10–20");
});

test("skipping keeps the old name; answering needs a name", () => {
  const skipped = normalizeOnboarding({ skipped: true, brandName: "X" }, { currentBrandName: "Old", now });
  assert.equal(skipped.brandName, "Old");
  assert.equal(describeOnboarding(skipped), "Пропустил опрос");
  assert.throws(() => normalizeOnboarding({ brandName: " " }, { currentBrandName: "Old", now }), PartnerOnboardingError);
});

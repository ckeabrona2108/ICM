import assert from "node:assert/strict";
import test from "node:test";

import {
  describeOnboarding,
  normalizeOnboarding,
  PartnerOnboardingError,
  readPartnerStudioAvailability
} from "../partner-onboarding";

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

test("settings keep multiple specialties and release choices using the survey storage format", () => {
  const value = normalizeOnboarding({
    brandName: "Night Shift",
    specialties: ["Битмейкер", "Студия звукозаписи", "Битмейкер", "unknown"],
    releaseMode: "own",
    releaseChannel: "other",
    releasesPerMonth: "1–4"
  }, { currentBrandName: "Old", now });
  assert.deepEqual(value.specialties, ["Студия звукозаписи", "Битмейкер"]);
  assert.equal(value.releaseMode, "own");
  assert.equal(value.releaseChannel, "other");
  assert.equal(value.releasesPerMonth, "1–4");
});

test("studio access follows specialty and preserves an existing calendar", async () => {
  const normalize = (specialties: string[]) => normalizeOnboarding(
    { brandName: "Night Shift", specialties },
    { currentBrandName: "Old", now }
  );
  const partnerId = "e19d6aa9-d334-4e16-bc01-4588dcfe660b";
  let hasWindows = false;
  const db = {
    platform_settings: { findUnique: async () => null },
    $queryRaw: async () => [{ present: hasWindows }]
  } as unknown as Parameters<typeof readPartnerStudioAvailability>[0];
  assert.equal(await readPartnerStudioAvailability(db, partnerId, normalize(["Битмейкер"])), false);
  assert.equal(await readPartnerStudioAvailability(db, partnerId, normalize(["Битмейкер", "Студия звукозаписи"])), true);
  hasWindows = true;
  assert.equal(await readPartnerStudioAvailability(db, partnerId, normalize(["Битмейкер"])), true);
});

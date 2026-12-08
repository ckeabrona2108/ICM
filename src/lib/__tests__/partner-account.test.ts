import assert from "node:assert/strict";
import test from "node:test";

import { describeCommissionBasis, readCommissionBasis } from "@/lib/commission-basis";
import {
  decidePartnerMonth,
  isPartnerTableMissing,
  moscowMonth,
  moscowMonthBounds,
  normalizeAccentColor,
  normalizePartnerSlug,
  PartnerAccountError,
  previousMoscowMonth,
  readPartnerSlugFromHost,
  shiftMonth
} from "@/lib/partner-account";
import { primaryArtistName } from "@/lib/partner-cabinet";
import {
  buildPartnerAccountPaymentUsage,
  getReleasePaymentDisplayFromRoles,
  getReleasePaymentUsageFromRoles,
  mergeReleaseRolesPaymentUsage
} from "@/lib/release-quota";
import { describeReleaseShare } from "@/lib/release-share";
import { resolveReleasePartnerCommission } from "@/lib/tariff-commission";

test("partner subdomain is a safe DNS label and never one of ours", () => {
  assert.equal(normalizePartnerSlug("  Pupkin-Records "), "pupkin-records");
  assert.throws(() => normalizePartnerSlug("www"), PartnerAccountError);
  assert.throws(() => normalizePartnerSlug("-bad"), PartnerAccountError);
  assert.throws(() => normalizePartnerSlug("ab"), PartnerAccountError);
  assert.throws(() => normalizePartnerSlug("a--b"), PartnerAccountError);
  assert.throws(() => normalizePartnerSlug("пупкин"), PartnerAccountError);
  assert.equal(normalizeAccentColor(""), "#7b3df5");
  assert.equal(normalizeAccentColor("#D85A30"), "#d85a30");
  assert.throws(() => normalizeAccentColor("red"), PartnerAccountError);
});

test("the host decides the partner landing", () => {
  assert.equal(readPartnerSlugFromHost("pupkin.icecreammusic.net"), "pupkin");
  assert.equal(readPartnerSlugFromHost("Pupkin.IceCreamMusic.net:443"), "pupkin");
  assert.equal(readPartnerSlugFromHost("www.icecreammusic.net"), null);
  assert.equal(readPartnerSlugFromHost("icecreammusic.net"), null);
  assert.equal(readPartnerSlugFromHost("a.b.icecreammusic.net"), null);
  assert.equal(readPartnerSlugFromHost("pupkin.example.com"), null);
});

test("months are Moscow calendar months", () => {
  // 31 Dec 22:30 UTC is already January 1st in Moscow.
  assert.equal(moscowMonth(new Date("2026-12-31T22:30:00Z")), "2027-01");
  assert.equal(previousMoscowMonth(new Date("2027-01-01T08:00:00Z")), "2026-12");
  assert.equal(shiftMonth("2027-01", -1), "2026-12");
  const { start, end } = moscowMonthBounds("2026-12");
  assert.equal(start.toISOString(), "2026-11-30T21:00:00.000Z");
  assert.equal(end.toISOString(), "2026-12-31T21:00:00.000Z");
});

test("one short month warns, the second in a row switches partner mode off", () => {
  const base = { enabledMonth: "2026-11", warnedMonth: null };
  assert.equal(decidePartnerMonth({ ...base, month: "2026-11", accepted: 0 }), "skip", "the month it was turned on");
  assert.equal(decidePartnerMonth({ ...base, month: "2026-12", accepted: 5 }), "ok");
  assert.equal(decidePartnerMonth({ ...base, month: "2026-12", accepted: 4 }), "warn");
  assert.equal(decidePartnerMonth({ ...base, month: "2027-01", accepted: 2, warnedMonth: "2026-12" }), "disable");
  assert.equal(decidePartnerMonth({ ...base, month: "2027-01", accepted: 7, warnedMonth: "2026-12" }), "ok");
  // A warning long ago does not count: short again only after a good month is a new warning.
  assert.equal(decidePartnerMonth({ ...base, month: "2027-03", accepted: 1, warnedMonth: "2026-12" }), "warn");
});

test("a partner release is free, keeps 10% (label 0%) and shows the 90% share", () => {
  const usage = buildPartnerAccountPaymentUsage({ partnerAccountId: "p-1", tier: "standard", usedAt: new Date("2026-12-08T10:00:00Z") });
  const roles = mergeReleaseRolesPaymentUsage({}, usage, { title: "Лёд" });
  const parsed = getReleasePaymentUsageFromRoles(roles);
  assert.equal(parsed?.type, "partner_account");
  assert.equal(parsed?.partnerAccountId, "p-1");
  assert.equal(getReleasePaymentDisplayFromRoles(roles).label, "Партнёрский кабинет");

  const commission = resolveReleasePartnerCommission(roles);
  assert.deepEqual(commission, { rate: 0.1, basis: { kind: "partner", tier: "standard" } });
  assert.equal(describeCommissionBasis(commission?.basis, commission?.rate), "Партнёр Стандарт · 10%");
  assert.deepEqual(readCommissionBasis({ kind: "partner", tier: "label" }), { kind: "partner", tier: "label" });
  assert.equal(describeReleaseShare(commission?.basis, commission?.rate ?? 0)?.percent, 90);

  const labelRoles = mergeReleaseRolesPaymentUsage({}, buildPartnerAccountPaymentUsage({ partnerAccountId: "p-2", tier: "label" }));
  assert.equal(resolveReleasePartnerCommission(labelRoles)?.rate, 0);
  assert.equal(resolveReleasePartnerCommission({ paymentUsage: { type: "subscription", usedAt: "2026-12-01" } }), null);
});

test("releases are grouped by their first main artist", () => {
  assert.equal(primaryArtistName("Вася, Петя"), "Вася");
  assert.equal(primaryArtistName("Вася feat. Маша"), "Вася");
  assert.equal(primaryArtistName("Вася & Петя"), "Вася");
  assert.equal(primaryArtistName("  "), "Без артиста");
});

test("a missing partner table means no partners, not a crash", () => {
  const raw = new Error('Raw query failed. Code: `42P01`. Message: `relation "icecream.partner_accounts" does not exist`');
  assert.equal(isPartnerTableMissing(raw), true);
  assert.equal(isPartnerTableMissing(new Error('relation "icecream.other" does not exist')), false);
  assert.equal(isPartnerTableMissing(new Error("connection refused")), false);
});

test("plan pause months are skipped and break the warning chain", async () => {
  const { decidePartnerMonth, normalizePlanPauses } = await import("../partner-account");
  assert.equal(decidePartnerMonth({ month: "2026-12", accepted: 0, enabledMonth: "2026-10", warnedMonth: "2026-11", paused: true }), "skip");
  // November warned, December paused: January short only warns again.
  assert.equal(decidePartnerMonth({ month: "2027-01", accepted: 1, enabledMonth: "2026-10", warnedMonth: "2026-11" }), "warn");
  assert.equal(decidePartnerMonth({ month: "2026-12", accepted: 0, enabledMonth: "2026-10", warnedMonth: "2026-11" }), "disable");
  assert.deepEqual(normalizePlanPauses({ months: ["2027-01", "2026-12", "2026-12", "2026-13", "x"] }), ["2026-12", "2027-01"]);
  assert.deepEqual(normalizePlanPauses(null), []);
});

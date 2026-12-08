import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizePartnerReleaseCode,
  PartnerAccountError,
  partnerCabinetRedirect,
  partnerReleaseCode
} from "../partner-account";
import { isPartnerHiddenPath } from "../partner-cabinet-scope";

test("overview, plugins, tariffs and referrals are hidden from a partner cabinet", () => {
  for (const path of [
    "/dashboard",
    "/dashboard?tab=1",
    "/dashboard/plugins",
    "/dashboard/plugins/glaze",
    "/dashboard/subscription",
    "/dashboard/referrals"
  ]) {
    assert.equal(isPartnerHiddenPath(path), true, path);
  }
});

test("the rest of the cabinet stays open to partners", () => {
  for (const path of [
    "/dashboard/partner",
    "/dashboard/releases/new",
    "/dashboard/statistics",
    "/dashboard/finance",
    "/dashboard/lucky-wheel",
    "/dashboard/ai-studio",
    "/dashboard/ai-studio/image?buyTokens=1",
    "/dashboard/ai-tokens",
    "/dashboard/video-snippets",
    "/dashboard/pluginsx",
    "/dashboard/subscriptions-history"
  ]) {
    assert.equal(isPartnerHiddenPath(path), false, path);
  }
});

test("a partner's release code is its slug in capitals", () => {
  assert.equal(partnerReleaseCode("ckeabrona"), "CKEABRONA");
  assert.equal(partnerReleaseCode("pupkin-rec"), "PUPKIN-REC");
});

test("a code set in the admin is normalised to capitals, empty means the default", () => {
  assert.equal(normalizePartnerReleaseCode(" ckb-2026 "), "CKB-2026");
  assert.equal(normalizePartnerReleaseCode(""), null);
  for (const bad of ["AB", "-ABC", "ABC-", "A--B", "КОД", "A B C", "X".repeat(21)]) {
    assert.throws(() => normalizePartnerReleaseCode(bad), PartnerAccountError, bad);
  }
});

test("an active partner works on its own subdomain, everyone else on www", () => {
  // Partner on www (or the bare domain) → its subdomain, same page.
  assert.equal(
    partnerCabinetRedirect({ host: "www.icecreammusic.net", path: "/dashboard/finance", partnerSlug: "ckeabrona" }),
    "https://ckeabrona.icecreammusic.net/dashboard/finance"
  );
  // Partner already at home.
  assert.equal(
    partnerCabinetRedirect({ host: "ckeabrona.icecreammusic.net", path: "/dashboard", partnerSlug: "ckeabrona" }),
    null
  );
  // Someone else's subdomain → their own.
  assert.equal(
    partnerCabinetRedirect({ host: "pupkin.icecreammusic.net", path: "/dashboard", partnerSlug: "ckeabrona" }),
    "https://ckeabrona.icecreammusic.net/dashboard"
  );
  // Not a partner (or switched off) on a subdomain → www.
  assert.equal(
    partnerCabinetRedirect({ host: "ckeabrona.icecreammusic.net", path: "/dashboard/releases?q=x", partnerSlug: null }),
    "https://www.icecreammusic.net/dashboard/releases?q=x"
  );
  // Regular artist on www, and anything on localhost: no move.
  assert.equal(partnerCabinetRedirect({ host: "www.icecreammusic.net", path: "/dashboard", partnerSlug: null }), null);
  assert.equal(partnerCabinetRedirect({ host: "localhost:3000", path: "/dashboard", partnerSlug: "ckeabrona" }), null);
});

import assert from "node:assert/strict";
import test from "node:test";

import { buildReleaseCopyIssues, type AuditRelease } from "@/lib/release-copy-audit";
import { isReleaseCopyClosed } from "@/lib/release-deletion-state";
import { pickFinancialReleaseMatchByNormalizedUpc, pickOpenFinanceTrack } from "@/lib/smart-catalog-sync-service";

const base: AuditRelease = {
  id: "orig",
  userId: "u1",
  userLabel: "Артист",
  title: "Песня",
  upc: "5063635661195",
  lifecycle: "approved",
  closed: false,
  copyOfReleaseId: null,
  createdAt: "2026-10-01T00:00:00Z",
  approvedAt: "2026-10-03T00:00:00Z"
};

test("isReleaseCopyClosed: hidden, merged and moved releases are closed, a deletion request is not", () => {
  assert.equal(isReleaseCopyClosed({ deletionRequest: { status: "deleted" } }), true);
  assert.equal(isReleaseCopyClosed({ mergedIntoReleaseId: "orig" }), true);
  assert.equal(isReleaseCopyClosed({ paymentMovedToReleaseId: "new" }), true);
  assert.equal(isReleaseCopyClosed({ deletionRequest: { status: "requested" } }), false);
  assert.equal(isReleaseCopyClosed({ deletionRequest: { status: "restored" } }), false);
  assert.equal(isReleaseCopyClosed(null), false);
});

test("a report row with the UPC goes to the live release, not to the hidden copy", () => {
  const picked = pickFinancialReleaseMatchByNormalizedUpc({
    normalizedUpc: "5063635661195",
    title: "Песня",
    candidates: [
      { id: "copy", upc: "5063635661195", title: "Песня", confirmed: true, roles: { mergedIntoReleaseId: "orig" } },
      { id: "orig", upc: "5063635661195", title: "Песня", confirmed: true, roles: {} }
    ]
  });
  assert.equal(picked?.release.id, "orig");
});

test("a hidden release still gets its rows when nothing else has the UPC", () => {
  const picked = pickFinancialReleaseMatchByNormalizedUpc({
    normalizedUpc: "5063635661195",
    title: "Песня",
    candidates: [{ id: "old", upc: "5063635661195", title: "Песня", confirmed: true, roles: { deletionRequest: { status: "deleted" } } }]
  });
  assert.equal(picked?.release.id, "old");
});

test("ISRC match prefers the track of the live release", () => {
  const closed = { id: "t-copy", release: { roles: { deletionRequest: { status: "deleted" } } } };
  const live = { id: "t-orig", release: { roles: {} } };
  assert.equal(pickOpenFinanceTrack([closed, live])?.id, "t-orig");
  assert.equal(pickOpenFinanceTrack([closed])?.id, "t-copy");
});

test("an edit approved on its own is reported once, not again as a shared UPC", () => {
  const copy: AuditRelease = { ...base, id: "copy", copyOfReleaseId: "orig", createdAt: "2026-11-01T00:00:00Z", approvedAt: "2026-11-02T00:00:00Z" };
  const issues = buildReleaseCopyIssues([base, copy], new Map());
  assert.deepEqual(issues.map((issue) => issue.kind), ["approved_copy"]);
  assert.deepEqual(
    issues[0].releases.map((release) => [release.id, release.primary, release.canHide]),
    [["orig", true, false], ["copy", false, true]]
  );
});

test("two live releases with one UPC: the first approved one is kept", () => {
  const later: AuditRelease = { ...base, id: "later", approvedAt: "2026-12-01T00:00:00Z", createdAt: "2026-11-30T00:00:00Z" };
  const issues = buildReleaseCopyIssues([later, base], new Map());
  assert.equal(issues.length, 1);
  assert.equal(issues[0].kind, "shared_upc");
  assert.equal(issues[0].releases[0].id, "orig");
  assert.equal(issues[0].releases[1].canHide, true);
});

test("merged copies and a normal pending edit are not duplicates", () => {
  const merged: AuditRelease = { ...base, id: "merged", copyOfReleaseId: "orig", closed: true };
  const pending: AuditRelease = { ...base, id: "pending", upc: null, copyOfReleaseId: "orig", lifecycle: "moderation", createdAt: "2026-12-20T00:00:00Z" };
  assert.deepEqual(buildReleaseCopyIssues([base, merged, pending], new Map(), new Date("2026-12-23T00:00:00Z")), []);
});

test("an old unsent copy is offered for hiding; money on a hidden copy is shown with the live release", () => {
  const stuck: AuditRelease = { ...base, id: "stuck", upc: null, copyOfReleaseId: "orig", lifecycle: "draft", createdAt: "2026-10-02T00:00:00Z" };
  const hidden: AuditRelease = { ...base, id: "hidden", copyOfReleaseId: "orig", closed: true };
  const issues = buildReleaseCopyIssues(
    [base, stuck, hidden],
    new Map([["hidden", { rows: 3, amount: 120.5 }]]),
    new Date("2026-12-23T00:00:00Z")
  );
  assert.deepEqual(issues.map((issue) => issue.kind), ["money_on_closed", "stuck_copy"]);
  assert.deepEqual(issues[0].releases.map((release) => release.id), ["hidden", "orig"]);
  assert.equal(issues[0].releases[0].canHide, false);
  assert.equal(issues[1].releases[1].canHide, true);
});

import assert from "node:assert/strict";
import test from "node:test";

import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { isReturnedUnpaidDraft, isUnpaidTooLong, withUnpaidReturned } from "@/lib/release-unpaid-return";

const now = new Date("2026-12-28T12:00:00.000Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
const release = (roles: Record<string, unknown>, confirmed = false) => ({
  status: "moderating",
  confirmed,
  roles: { lifecycleState: "moderation", submittedToModeration: true, ...roles }
});

test("only a release unpaid for more than two weeks goes back", () => {
  assert.equal(isUnpaidTooLong(release({ timeline: { submittedAt: daysAgo(27) } }), now), true);
  assert.equal(isUnpaidTooLong(release({ timeline: { submittedAt: daysAgo(13.9) } }), now), false);
  assert.equal(isUnpaidTooLong(release({ timeline: { submittedAt: daysAgo(27) } }, true), now), false, "paid");
  assert.equal(isUnpaidTooLong(release({ timeline: { submittedAt: daysAgo(27) }, lifecycleState: "draft" }), now), false);
  assert.equal(isUnpaidTooLong(release({}), now), false, "age unknown");
  assert.equal(isUnpaidTooLong(release({ timeline: { submittedAt: daysAgo(27), queuedAt: daysAgo(1) } }), now), false, "contract checked yesterday");
  assert.equal(
    isUnpaidTooLong(release({ timeline: { submittedAt: daysAgo(27) }, extrasSupplement: { paid: {}, amountRub: 150, requestedAt: daysAgo(2) } }), now),
    false,
    "asked for extras two days ago"
  );
});

test("a never paid release becomes a draft; one waiting for extras keeps what was paid", () => {
  const plain = withUnpaidReturned(release({ timeline: { submittedAt: daysAgo(27) }, paymentReminders: { waitingSince: daysAgo(27) } }).roles, now);
  assert.equal(plain.toDraft, true);
  assert.equal(getReleaseLifecycleStatus("moderating", plain.roles), "draft");
  assert.equal("paymentReminders" in plain.roles, false);
  assert.equal(isReturnedUnpaidDraft({ status: "moderating", roles: plain.roles }), true);
  assert.equal(isReturnedUnpaidDraft({ status: "moderating", roles: { ...plain.roles, lifecycleState: "moderation" } }), false, "sent again");

  const extras = withUnpaidReturned(release({ extrasSupplement: { paid: {}, amountRub: 150, requestedAt: daysAgo(20) } }).roles, now);
  assert.equal(extras.toDraft, false);
  assert.equal(getReleaseLifecycleStatus("moderating", extras.roles), "changes_required");
  assert.ok(extras.roles.extrasSupplement);
});

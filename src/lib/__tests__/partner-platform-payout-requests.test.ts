import assert from "node:assert/strict";
import test from "node:test";

import type { ArtistPayoutLine } from "@/lib/partner-platform-payouts";
import { effectiveShare } from "@/lib/partner-platform-payouts";
import { requestableLines, type PayoutRequest } from "@/lib/partner-platform-payout-requests";
import { parsePlatformReceiptPath } from "@/lib/partner-platform-media";
import { afterAttempt, WEBHOOK_RETRY_DELAYS_MS, type WebhookDelivery } from "@/lib/partner-platform-webhooks";

const line = (reportId: string, amount: number, paidAt: string | null = null) =>
  ({ reportId, partyKey: "u1", quarterLabel: reportId, role: "owner", amount, paidAt }) as unknown as ArtistPayoutLine;

const request = (status: PayoutRequest["status"], reportIds: string[], userId = "u1"): PayoutRequest => ({
  id: `r-${status}-${reportIds.join()}`,
  userId,
  name: "",
  email: "",
  amount: 0,
  lines: reportIds.map((reportId) => ({ reportId, partyKey: "u1", quarterLabel: reportId, role: "owner", amount: 0 })),
  method: "card",
  detailsSealed: "",
  comment: null,
  createdAt: "2026-12-23T00:00:00.000Z",
  status,
  decidedAt: null,
  note: null
});

test("a payout request takes only unpaid lines that no waiting request holds", () => {
  const lines = [line("q1", 100, "2026-10-01T00:00:00.000Z"), line("q2", 200), line("q3", 300), line("q4", 0)];
  assert.deepEqual(requestableLines(lines, [], "u1").map((item) => item.reportId), ["q2", "q3"]);
  assert.deepEqual(requestableLines(lines, [request("pending", ["q2"])], "u1").map((item) => item.reportId), ["q3"]);
  // a declined or cancelled request frees its lines again; someone else's request does not hold ours
  assert.deepEqual(requestableLines(lines, [request("declined", ["q2"]), request("cancelled", ["q3"]), request("pending", ["q2", "q3"], "u2")], "u1").map((item) => item.reportId), ["q2", "q3"]);
});

test("an accepted individual share applies only to reports after it was accepted", () => {
  const marks = { shares: { a: 80 }, shareHistory: { a: [{ share: 80, from: "2026-12-01T00:00:00.000Z" }] } };
  assert.equal(effectiveShare(marks, "a", "2026-11-15T00:00:00.000Z", 70), 70);
  assert.equal(effectiveShare(marks, "a", "2026-12-10T00:00:00.000Z", 70), 80);
  assert.equal(effectiveShare(marks, "b", "2026-12-10T00:00:00.000Z", 70), 70);
});

test("webhook tries: delivered on 2xx, retried on the schedule, then given up", () => {
  const now = new Date("2026-12-23T10:00:00.000Z");
  let entry: WebhookDelivery = { id: "dlv_1", event: "release.approved", body: "{}", createdAt: now.toISOString(), attempts: 0, state: "pending", lastStatus: null, lastAt: null, nextAt: null };
  entry = afterAttempt(entry, 500, now);
  assert.equal(entry.state, "pending");
  assert.equal(new Date(entry.nextAt!).getTime() - now.getTime(), WEBHOOK_RETRY_DELAYS_MS[0]);
  for (let index = 1; index < WEBHOOK_RETRY_DELAYS_MS.length; index += 1) entry = afterAttempt(entry, 0, now);
  assert.equal(entry.state, "pending");
  entry = afterAttempt(entry, 0, now);
  assert.equal(entry.state, "failed");
  assert.equal(entry.nextAt, null);
  assert.equal(afterAttempt({ ...entry, attempts: 0, state: "pending" }, 204, now).state, "delivered");
  assert.equal(afterAttempt({ ...entry, attempts: 0, state: "pending" }, 500, now, false).state, "failed");
});

test("receipt paths are parsed strictly", () => {
  const name = `${"a".repeat(64)}.pdf`;
  assert.equal(parsePlatformReceiptPath(`/api/partner/platform/receipt/7f7c6a1e-1111-4222-8333-944455556666/${name}`)?.fileName, name);
  assert.equal(parsePlatformReceiptPath("/api/partner/platform/receipt/7f7c6a1e-1111-4222-8333-944455556666/abc.exe"), null);
  assert.equal(parsePlatformReceiptPath("/api/partner/platform/receipt/../../etc/passwd"), null);
  assert.equal(parsePlatformReceiptPath("https://evil.example/receipt.pdf"), null);
});

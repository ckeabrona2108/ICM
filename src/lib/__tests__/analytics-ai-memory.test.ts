import assert from "node:assert/strict";
import test from "node:test";

import { countReview, finishReview, recallReview, rememberReview, reviewsToday, startReview } from "@/lib/analytics-ai-memory";
import type { AnalyticsAiInsightView } from "@/lib/analytics-ai-service";

const NOW = Date.parse("2026-12-26T10:00:00.000Z");
const HOUR = 3_600_000;

test("a finished review is kept for six hours", () => {
  const insight = { id: "one" } as AnalyticsAiInsightView;
  rememberReview(["hash", "latest"], insight, NOW);
  assert.equal(recallReview("hash", NOW + 5 * HOUR), insight);
  assert.equal(recallReview("latest", NOW + 5 * HOUR), insight);
  assert.equal(recallReview("hash", NOW + 7 * HOUR), null);
});

test("paid reviews are counted per person and per day, one at a time", () => {
  countReview("a", NOW);
  countReview("a", NOW);
  assert.equal(reviewsToday("a", NOW), 2);
  assert.equal(reviewsToday("b", NOW), 0);
  countReview("b", NOW + 24 * HOUR);
  assert.equal(reviewsToday("a", NOW), 0);

  assert.equal(startReview("a"), true);
  assert.equal(startReview("a"), false);
  finishReview("a");
  assert.equal(startReview("a"), true);
  finishReview("a");
});

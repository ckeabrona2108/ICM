import assert from "node:assert/strict";
import test from "node:test";

import { keepTrueFacts } from "@/lib/analytics-ai-facts";
import type { AnalyticsAiResponse, AnalyticsContext } from "@/lib/analytics-ai-service";

const context = {
  period_days: 30,
  overview: { total_streams: 1000, total_pay_streams: 600, streams_change_percent: 8 },
  top_releases: [], top_tracks: [], genre_performance: [], top_platforms: [],
  top_countries: [
    { country: "Россия", streams: 740, pay_streams: 440, change_percent: 8 },
    { country: "Казахстан", streams: 100, pay_streams: 60, change_percent: 7 }
  ],
  audience: { age: [{ label: "18–24", streams: 340 }, { label: "25–34", streams: 660 }], gender: [], device: [], os: [] }
} as unknown as AnalyticsContext;

test("a review point with an invented percent never reaches the artist", () => {
  const review = {
    summary: "Рост на 8%. На Россию приходится 93% прослушиваний.",
    key_findings: [
      { title: "Россия впереди", details: "Это 74% прослушиваний и 440 платных прослушиваний.", based_on: "" },
      { title: "Две страны", details: "Вместе 84%.", based_on: "" }
    ],
    recommendations: [{ title: "Снимите видео", details: "Три ролика за неделю.", priority: "high" }],
    risks: [{ title: "Одна страна", details: "93% прослушиваний из России." }],
    next_steps: ["Выложить видео"],
    best_performing: { release: null, track: null, country: null, platform: null, genre: null }
  } as AnalyticsAiResponse;
  const checked = keepTrueFacts(review, context);

  assert.equal(checked.summary, "Рост на 8%.");
  assert.equal(checked.key_findings.length, 2);
  assert.match(checked.key_findings[0].details, /440 прослушиваний больше 30 секунд/u);
  assert.equal(checked.recommendations.length, 1);
  assert.deepEqual(checked.risks, []);
});

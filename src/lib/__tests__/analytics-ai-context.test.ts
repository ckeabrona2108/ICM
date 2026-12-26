import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import { buildAnalyticsAiContext } from "@/lib/analytics-ai-context";

test("the AI review gets an empty but complete context when there are no reports", async () => {
  const prisma = new Proxy({}, {
    get: () => new Proxy({}, { get: (_target, method) => async () => (method === "findFirst" || method === "findUnique" ? null : []) })
  }) as unknown as PrismaClient;
  const context = await buildAnalyticsAiContext(prisma, { user_id: "11111111-2222-4333-8444-555555555555", period_days: 180 });

  assert.equal(context.period_days, 180);
  assert.equal(context.overview.total_streams, 0);
  assert.deepEqual(context.top_releases, []);
  assert.deepEqual(context.audience.age, []);
});

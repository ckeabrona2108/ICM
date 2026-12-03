import assert from "node:assert/strict";
import test from "node:test";

import {
  AI_QUEUE_FAILED_MESSAGE,
  advanceQueuedAiGeneration,
  isFalQueueExpired,
  readStoredFalQueue
} from "@/lib/ai-generation-queue";
import { submitFalQueueRequest } from "@/lib/fal";
import { buildFalLowBalanceTelegramText, shouldSendFalLowBalanceAlert } from "@/lib/fal-balance";

const QUEUE_BASE = "https://queue.fal.run/xai/grok-imagine-video/text-to-video/requests/req-1";

type FakeRecord = {
  id: string;
  user_id: string;
  section: string;
  model_code: string;
  status: string;
  cost_tokens: number;
  result_url: string | null;
  error_message: string | null;
  parameters: Record<string, unknown>;
};

function makeRecord(overrides: Partial<FakeRecord> = {}, submittedAt = new Date().toISOString()): FakeRecord {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    user_id: "22222222-2222-4222-8222-222222222222",
    section: "video",
    model_code: "xai/grok-imagine-video",
    status: "processing",
    // 0 tokens: the refund (a DB transaction) is not part of these tests.
    cost_tokens: 0,
    result_url: null,
    error_message: null,
    parameters: {
      Quality: "480p",
      falQueue: { requestId: "req-1", statusUrl: `${QUEUE_BASE}/status`, responseUrl: QUEUE_BASE, submittedAt, endpointId: "x" }
    },
    ...overrides
  };
}

function fakePrisma(record: FakeRecord) {
  const matches = (where: { id: string; status?: string | { in: string[] } }) =>
    where.id === record.id &&
    (where.status === undefined ||
      (typeof where.status === "string" ? record.status === where.status : where.status.in.includes(record.status)));
  return {
    record,
    ai_generations: {
      findFirst: async ({ where }: { where: { id: string; user_id?: string } }) =>
        where.id === record.id && (!where.user_id || where.user_id === record.user_id) ? { ...record } : null,
      updateMany: async ({ where, data }: { where: { id: string; status?: string | { in: string[] } }; data: Partial<FakeRecord> }) => {
        if (!matches(where)) return { count: 0 };
        Object.assign(record, data);
        return { count: 1 };
      },
      update: async ({ data }: { data: Partial<FakeRecord> }) => {
        Object.assign(record, data);
        return { ...record };
      }
    }
  } as unknown as Parameters<typeof advanceQueuedAiGeneration>[0]["prisma"] & { record: FakeRecord };
}

type Call = { url: string; method: string };

function mockFal(routes: (call: Call) => { status: number; body: unknown }) {
  const calls: Call[] = [];
  const original = globalThis.fetch;
  process.env.FAL_KEY = "test-key";
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(input), method: init?.method ?? "GET" };
    calls.push(call);
    const { status, body } = routes(call);
    return new Response(body == null ? "" : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

test("queue info is read back from the generation parameters", () => {
  const queue = readStoredFalQueue(makeRecord().parameters);
  assert.equal(queue?.requestId, "req-1");
  assert.equal(readStoredFalQueue({ Quality: "480p" }), null);
  assert.equal(isFalQueueExpired({ submittedAt: new Date(Date.now() - 61 * 60_000).toISOString() }), true);
  assert.equal(isFalQueueExpired({ submittedAt: new Date(Date.now() - 5 * 60_000).toISOString() }), false);
});

test("a video still in the fal queue stays processing", async () => {
  const fal = mockFal(() => ({ status: 202, body: { status: "IN_PROGRESS" } }));
  try {
    const prisma = fakePrisma(makeRecord());
    const state = await advanceQueuedAiGeneration({ prisma, generationId: prisma.record.id });
    assert.deepEqual(state, { status: "processing" });
    assert.equal(prisma.record.status, "processing");
    assert.deepEqual(fal.calls.map((call) => call.url), [`${QUEUE_BASE}/status`]);
  } finally {
    fal.restore();
  }
});

test("a finished video is saved as completed with its result", async () => {
  const videoUrl = "https://v3.fal.media/files/out.mp4";
  const fal = mockFal((call) => {
    if (call.url.endsWith("/status")) return { status: 200, body: { status: "COMPLETED" } };
    if (call.url === QUEUE_BASE) return { status: 200, body: { video: { url: videoUrl } } };
    // The copy to our storage fails here, so the fal URL is kept.
    return { status: 404, body: null };
  });
  try {
    const prisma = fakePrisma(makeRecord());
    const state = await advanceQueuedAiGeneration({ prisma, generationId: prisma.record.id });
    assert.deepEqual(state, { status: "completed", resultUrl: videoUrl });
    assert.equal(prisma.record.status, "completed");
    assert.equal(prisma.record.result_url, videoUrl);
    assert.equal(prisma.record.parameters.sourceUrl, videoUrl);
    assert.ok(prisma.record.parameters.falQueue);
  } finally {
    fal.restore();
  }
});

test("a fal error marks the video failed", async () => {
  const fal = mockFal(() => ({ status: 200, body: { status: "COMPLETED", error: "boom", error_type: "content_policy" } }));
  try {
    const prisma = fakePrisma(makeRecord());
    const state = await advanceQueuedAiGeneration({ prisma, generationId: prisma.record.id });
    assert.equal(state.status, "failed");
    assert.equal(prisma.record.status, "failed");
    assert.equal(prisma.record.error_message, AI_QUEUE_FAILED_MESSAGE);
    // A second look does not fail (or refund) it again.
    const again = await advanceQueuedAiGeneration({ prisma, generationId: prisma.record.id });
    assert.equal(again.status, "failed");
  } finally {
    fal.restore();
  }
});

test("a video stuck for over an hour is cancelled at fal and failed", async () => {
  const fal = mockFal(() => ({ status: 202, body: { status: "IN_QUEUE" } }));
  try {
    const prisma = fakePrisma(makeRecord({}, new Date(Date.now() - 2 * 60 * 60_000).toISOString()));
    const state = await advanceQueuedAiGeneration({ prisma, generationId: prisma.record.id });
    assert.equal(state.status, "failed");
    assert.ok(fal.calls.some((call) => call.method === "PUT" && call.url === `${QUEUE_BASE}/cancel`));
  } finally {
    fal.restore();
  }
});

test("another artist's generation is not found", async () => {
  const prisma = fakePrisma(makeRecord());
  const state = await advanceQueuedAiGeneration({
    prisma,
    generationId: prisma.record.id,
    userId: "33333333-3333-4333-8333-333333333333"
  });
  assert.deepEqual(state, { status: "missing" });
});

test("submitting to the fal queue returns the request urls", async () => {
  const fal = mockFal(() => ({
    status: 200,
    body: { request_id: "req-9", status_url: `${QUEUE_BASE}/status`, response_url: QUEUE_BASE }
  }));
  try {
    const submission = await submitFalQueueRequest({ modelId: "xai/grok-imagine-video/text-to-video", input: { prompt: "x" } });
    assert.deepEqual(submission, { requestId: "req-9", statusUrl: `${QUEUE_BASE}/status`, responseUrl: QUEUE_BASE });
    assert.equal(fal.calls[0]?.method, "POST");
    assert.match(fal.calls[0]?.url ?? "", /^https:\/\/queue\.fal\.run\/xai\/grok-imagine-video\/text-to-video$/u);
  } finally {
    fal.restore();
  }
});

test("low fal balance alerts once, then every 12 hours, and resets after a top-up", () => {
  const hour = 60 * 60 * 1000;
  let state = { lastAlertAt: null as number | null, wasLow: false };

  let step = shouldSendFalLowBalanceAlert(state, 8, 5, 0);
  assert.equal(step.send, false);
  state = step.next;

  step = shouldSendFalLowBalanceAlert(state, 4.2, 5, hour);
  assert.equal(step.send, true);
  state = step.next;

  step = shouldSendFalLowBalanceAlert(state, 3.9, 5, 2 * hour);
  assert.equal(step.send, false);
  state = step.next;

  step = shouldSendFalLowBalanceAlert(state, 3.1, 5, 13 * hour);
  assert.equal(step.send, true);
  state = step.next;

  step = shouldSendFalLowBalanceAlert(state, 20, 5, 14 * hour);
  assert.equal(step.send, false);
  state = step.next;

  step = shouldSendFalLowBalanceAlert(state, 4, 5, 15 * hour);
  assert.equal(step.send, true);
});

test("the low balance message shows the amount and the top-up link", () => {
  const text = buildFalLowBalanceTelegramText({ balance: 3.456, currency: "USD", threshold: 5 });
  assert.match(text, /Осталось: 3\.46 \$/u);
  assert.match(text, /https:\/\/fal\.ai\/dashboard\/billing/u);
});

test("a quoted FAL_KEY from an env file is used without the quotes", async () => {
  const fal = mockFal(() => ({ status: 200, body: { request_id: "r", status_url: `${QUEUE_BASE}/status`, response_url: QUEUE_BASE } }));
  const seen: string[] = [];
  const mocked = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    seen.push(String(new Headers(init?.headers).get("Authorization")));
    return mocked(input, init);
  }) as typeof fetch;
  try {
    process.env.FAL_KEY = '"abc:def"';
    await submitFalQueueRequest({ modelId: "x/y", input: {} });
    assert.equal(seen[0], "Key abc:def");
  } finally {
    globalThis.fetch = mocked;
    fal.restore();
  }
});

test("media range requests are answered in 1 MB parts so they always finish", async () => {
  const { capMediaRange } = await import("@/lib/ai-result-storage");
  assert.equal(capMediaRange("bytes=0-"), "bytes=0-1048575");
  assert.equal(capMediaRange("bytes=5000000-"), "bytes=5000000-6048575");
  assert.equal(capMediaRange("bytes=0-99"), "bytes=0-99");
  assert.equal(capMediaRange(null), undefined);
  assert.equal(capMediaRange("bytes=-500"), "bytes=-500");
});

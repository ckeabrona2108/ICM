import type { AnalyticsAiInsightView } from "@/lib/analytics-ai-service";

/**
 * Finished reviews live in the server's memory: the database has no table for them.
 * The same question within six hours costs nothing, and reopening the page shows the last answer.
 * Kept on globalThis because Next bundles the two review routes separately.
 */
const KEEP_MS = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 500;

type Store = {
  done: Map<string, { insight: AnalyticsAiInsightView; expires: number }>;
  running: Set<string>;
  runs: Map<string, number>;
};

const holder = globalThis as typeof globalThis & { __icmAnalyticsReviews?: Store };
const store: Store = (holder.__icmAnalyticsReviews ??= { done: new Map(), running: new Set(), runs: new Map() });

export function rememberReview(keys: string[], insight: AnalyticsAiInsightView, now = Date.now()): void {
  for (const key of keys) {
    store.done.delete(key);
    store.done.set(key, { insight, expires: now + KEEP_MS });
  }
  while (store.done.size > MAX_ENTRIES) store.done.delete(store.done.keys().next().value as string);
}

export function recallReview(key: string, now = Date.now()): AnalyticsAiInsightView | null {
  const entry = store.done.get(key);
  if (!entry) return null;
  if (entry.expires > now) return entry.insight;
  store.done.delete(key);
  return null;
}

/** One review at a time per person: a double click must not pay twice. */
export function startReview(userId: string): boolean {
  if (store.running.has(userId)) return false;
  store.running.add(userId);
  return true;
}

export function finishReview(userId: string): void {
  store.running.delete(userId);
}

function dayKey(userId: string, now: number): string {
  return `${new Date(now).toISOString().slice(0, 10)}:${userId}`;
}

export function reviewsToday(userId: string, now = Date.now()): number {
  return store.runs.get(dayKey(userId, now)) ?? 0;
}

export function countReview(userId: string, now = Date.now()): void {
  const today = new Date(now).toISOString().slice(0, 10);
  for (const key of store.runs.keys()) if (!key.startsWith(today)) store.runs.delete(key);
  store.runs.set(dayKey(userId, now), reviewsToday(userId, now) + 1);
}

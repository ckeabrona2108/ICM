import { sweepQueuedAiGenerations } from "@/lib/ai-generation-queue";
import { checkFalBalanceAndAlert, hasFalBillingKey } from "@/lib/fal-balance";
import { prisma } from "@/lib/prisma";

const QUEUE_SWEEP_MS = 2 * 60 * 1000;
const BALANCE_CHECK_MS = 30 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 90 * 1000;

const globalForTimer = globalThis as unknown as { aiStudioTimers?: NodeJS.Timeout[] };

let sweeping = false;

async function sweepOnce() {
  if (sweeping) return;
  sweeping = true;
  try {
    const result = await sweepQueuedAiGenerations(prisma);
    if (result.checked && (result.results.completed || result.results.failed)) {
      console.info("[ai-studio-queue]", result);
    }
  } catch (error) {
    console.error("[ai-studio-queue] sweep failed", error);
  } finally {
    sweeping = false;
  }
}

async function checkBalanceOnce() {
  try {
    const result = await checkFalBalanceAndAlert();
    if (result.alerted) console.warn("[fal-balance] low balance alert sent", { balance: result.balance });
  } catch (error) {
    console.error("[fal-balance] check failed", error);
  }
}

/** AI Studio background work, once per server process: queued videos and the fal.ai balance. */
export function startAiStudioTimer() {
  if (globalForTimer.aiStudioTimers) return;
  const timers: NodeJS.Timeout[] = [];

  setTimeout(() => void sweepOnce(), FIRST_RUN_DELAY_MS).unref?.();
  timers.push(setInterval(() => void sweepOnce(), QUEUE_SWEEP_MS));

  if (hasFalBillingKey()) {
    setTimeout(() => void checkBalanceOnce(), FIRST_RUN_DELAY_MS).unref?.();
    timers.push(setInterval(() => void checkBalanceOnce(), BALANCE_CHECK_MS));
  }

  timers.forEach((timer) => timer.unref?.());
  globalForTimer.aiStudioTimers = timers;
  console.info("[ai-studio-timer] started", {
    queueSweepEveryMin: QUEUE_SWEEP_MS / 60_000,
    balanceCheck: hasFalBillingKey() ? `every ${BALANCE_CHECK_MS / 60_000} min` : "off (no FAL_BILLING_KEY)"
  });
}

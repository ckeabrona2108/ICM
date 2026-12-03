import { sendTelegramMessage } from "@/lib/telegram-notifier";

/**
 * fal.ai prepaid balance. Read with a separate read-only key (`FAL_BILLING_KEY`, «Billing» preset in
 * the fal dashboard): the generation key (`FAL_KEY`, «API» preset) is not allowed to read billing.
 */

const BILLING_URL = "https://api.fal.ai/v1/account/billing?expand=credits";
const DEFAULT_LOW_BALANCE_USD = 5;
const REPEAT_ALERT_MS = 12 * 60 * 60 * 1000;

// `docker run --env-file` keeps quotes literally.
function readEnv(name: string): string {
  return (process.env[name]?.trim() ?? "").replace(/^(["'])(.*)\1$/u, "$2").trim();
}

export function hasFalBillingKey(): boolean {
  return readEnv("FAL_BILLING_KEY").length > 0;
}

export function getFalLowBalanceThresholdUsd(): number {
  const value = Number(readEnv("FAL_LOW_BALANCE_USD"));
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_LOW_BALANCE_USD;
}

/** Current fal.ai credit balance, or null when the billing key is missing or fal does not answer. */
export async function fetchFalCreditBalance(): Promise<{ balance: number; currency: string } | null> {
  const key = readEnv("FAL_BILLING_KEY");
  if (!key) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(BILLING_URL, {
      headers: { Accept: "application/json", Authorization: `Key ${key}` },
      signal: controller.signal,
      cache: "no-store"
    });
    if (!response.ok) {
      console.error("[fal-balance] billing request failed", { status: response.status });
      return null;
    }
    const payload = (await response.json().catch(() => null)) as
      | { credits?: { current_balance?: unknown; currency?: unknown } }
      | null;
    const balance = Number(payload?.credits?.current_balance);
    if (!Number.isFinite(balance)) return null;
    const currency = typeof payload?.credits?.currency === "string" ? payload.credits.currency : "USD";
    return { balance, currency };
  } catch (error) {
    console.error("[fal-balance] billing request error", { error: error instanceof Error ? error.message : String(error) });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function buildFalLowBalanceTelegramText(params: { balance: number; currency: string; threshold: number }): string {
  const amount = `${params.balance.toFixed(2)} ${params.currency === "USD" ? "$" : params.currency}`;
  return [
    "Заканчиваются деньги на fal.ai",
    "",
    `Осталось: ${amount} (порог ${params.threshold} $).`,
    "Когда баланс кончится, генерации в AI-студии перестанут работать, а помощник замолчит.",
    "",
    "Пополнить:",
    "https://fal.ai/dashboard/billing"
  ].join("\n");
}

type AlertState = { lastAlertAt: number | null; wasLow: boolean };
const globalForAlert = globalThis as unknown as { falBalanceAlertState?: AlertState };

/**
 * Decides whether to alert: on the first check below the threshold, then at most every 12 hours
 * while it stays low. Going back above the threshold resets it.
 */
export function shouldSendFalLowBalanceAlert(state: AlertState, balance: number, threshold: number, now: number): {
  send: boolean;
  next: AlertState;
} {
  if (balance >= threshold) return { send: false, next: { lastAlertAt: null, wasLow: false } };
  const due = !state.wasLow || state.lastAlertAt == null || now - state.lastAlertAt >= REPEAT_ALERT_MS;
  return due
    ? { send: true, next: { lastAlertAt: now, wasLow: true } }
    : { send: false, next: { ...state, wasLow: true } };
}

/** One check: reads the balance and tells the admin bot when it is low. */
export async function checkFalBalanceAndAlert(now: number = Date.now()): Promise<{ balance: number | null; alerted: boolean }> {
  const result = await fetchFalCreditBalance();
  if (!result) return { balance: null, alerted: false };

  const threshold = getFalLowBalanceThresholdUsd();
  const state = globalForAlert.falBalanceAlertState ?? { lastAlertAt: null, wasLow: false };
  const decision = shouldSendFalLowBalanceAlert(state, result.balance, threshold, now);
  globalForAlert.falBalanceAlertState = decision.next;
  if (!decision.send) return { balance: result.balance, alerted: false };

  const sent = await sendTelegramMessage(
    buildFalLowBalanceTelegramText({ balance: result.balance, currency: result.currency, threshold })
  ).catch(() => false);
  if (!sent) {
    // Try again on the next check instead of waiting 12 hours.
    globalForAlert.falBalanceAlertState = state;
  }
  return { balance: result.balance, alerted: sent };
}

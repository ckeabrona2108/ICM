/** Client-safe rules of the artist assistant (no server imports). */

/** Messages a day on PRO and ENTERPRISE; other artists do not get the assistant. */
export const ASSISTANT_DAILY_LIMIT = 30;
export const ASSISTANT_MAX_PROMPT_CHARS = 4000;

/** The assistant comes with PRO and ENTERPRISE only. */
export function hasAssistantAccess(plan: string, hasActiveSubscription: boolean): boolean {
  return hasActiveSubscription && (plan === "PRO" || plan === "ENTERPRISE");
}

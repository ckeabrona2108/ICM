import { startAiStudioTimer } from "@/lib/ai-studio-timer";
import { startGutTimer } from "@/lib/gut/timer";
import { startLegacyTimer } from "@/lib/legacy/timer";
import { startPlatformLinksDailyTimer } from "@/lib/platform-links-daily-timer";
import { startReleasePaymentFollowupTimer } from "@/lib/release-payment-followup-timer";

/** Every minute: webhooks a partner's site did not take, and quarterly statements waiting in the mail queue. */
function startPartnerWebhookRetries() {
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const [{ retryDueWebhooks }, { prisma }] = await Promise.all([import("@/lib/partner-platform-webhooks"), import("@/lib/prisma")]);
      const result = await retryDueWebhooks(prisma);
      if (result.tried) console.info("[partner-webhook] retries", result);
      const { drainStatementQueue } = await import("@/lib/partner-platform-mail-queue");
      const mail = await drainStatementQueue(prisma);
      if (mail.sent || mail.failed) console.info("[partner-mail-queue]", mail);
    } catch (error) {
      console.error("[partner-webhook] retry run failed", error);
    } finally {
      running = false;
    }
  }, 60_000).unref();
}

export function startInAppSchedules() {
  if (process.env.NODE_ENV !== "production") return;
  if (process.env.DISABLE_IN_APP_CRON === "1") return;
  startReleasePaymentFollowupTimer();
  startPlatformLinksDailyTimer();
  startAiStudioTimer();
  startLegacyTimer();
  startGutTimer();
  startPartnerWebhookRetries();
  if ([process.env.PARTNER_CONNECT_TELEGRAM_ENABLED, process.env.PARTNER_CONNECT_VK_ENABLED].includes("true")) {
    let running = false;
    setInterval(async () => {
      if (running) return;
      running = true;
      try {
        const { maintainConnect } = await import("@/lib/connect/outbox");
        await maintainConnect();
      } catch {
        console.error("[connect] background delivery failed");
      } finally {
        running = false;
      }
    }, 60_000).unref();
  }
}

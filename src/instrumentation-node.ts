import { startAiStudioTimer } from "@/lib/ai-studio-timer";
import { startLegacyTimer } from "@/lib/legacy/timer";
import { startPlatformLinksDailyTimer } from "@/lib/platform-links-daily-timer";
import { startReleasePaymentFollowupTimer } from "@/lib/release-payment-followup-timer";

export function startInAppSchedules() {
  if (process.env.NODE_ENV !== "production") return;
  if (process.env.DISABLE_IN_APP_CRON === "1") return;
  startReleasePaymentFollowupTimer();
  startPlatformLinksDailyTimer();
  startAiStudioTimer();
  startLegacyTimer();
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

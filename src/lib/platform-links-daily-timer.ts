import { runPartnerPlanReminders, runPartnerWeeklyDigest } from "@/lib/partner-digest";
import { runPartnerMonthlyJob } from "@/lib/partner-monthly-job";
import { runDailyPlatformLinkJob } from "@/lib/platform-link-discovery-service";
import { prisma } from "@/lib/prisma";
import { runApprovedMasterReminders } from "@/lib/release-masters";
import { runReleaseTipsJob } from "@/lib/release-tips";
import { runAppBotWeeklyDigest } from "@/lib/telegram-app-bot-digest";
import { runZvonkoLinkJob } from "@/lib/zvonko-link-service";

const CHECK_EVERY_MS = 15 * 60 * 1000;
/** Moscow hour the daily search runs at (quiet time for the site). */
const RUN_AT_MOSCOW_HOUR = 6;
/** Moscow hour the distributor's smart links are re-read: right as releases go live at 00:00. */
const ZVONKO_AT_MOSCOW_HOUR = 0;
/** Moscow hour the post-release tips go out (daytime, not at night). */
const TIPS_AT_MOSCOW_HOUR = 12;
/** Moscow hour the partners' monthly minimum is checked (acts only once a month, on the 1st run). */
const PARTNERS_AT_MOSCOW_HOUR = 10;

const globalForTimer = globalThis as unknown as { platformLinksDailyTimer?: NodeJS.Timeout };

let running = false;
let lastRunDay: string | null = null;
let zvonkoRunning = false;
let lastZvonkoDay: string | null = null;
let tipsRunning = false;
let lastTipsDay: string | null = null;
let partnersRunning = false;
let lastPartnersDay: string | null = null;

async function tickPartners(day: string, hour: number) {
  if (partnersRunning || hour !== PARTNERS_AT_MOSCOW_HOUR || lastPartnersDay === day) return;
  partnersRunning = true;
  lastPartnersDay = day;
  try {
    const report = await runPartnerMonthlyJob(prisma);
    if (report.results.length > 0) console.info("[partner-monthly]", report);
  } catch (error) {
    console.error("[partner-monthly] run failed", error);
  }
  // Plan reminders (mid-month, last days) and the Monday digest: each sends once, safe to re-run.
  try {
    console.info("[partner-plan-reminders]", await runPartnerPlanReminders(prisma));
  } catch (error) {
    console.error("[partner-plan-reminders] run failed", error);
  }
  try {
    const digest = await runPartnerWeeklyDigest(prisma);
    if (digest.sent > 0) console.info("[partner-digest]", digest);
  } catch (error) {
    console.error("[partner-digest] run failed", error);
  } finally {
    partnersRunning = false;
  }
}

async function tickTips(day: string, hour: number) {
  if (tipsRunning || hour !== TIPS_AT_MOSCOW_HOUR || lastTipsDay === day) return;
  tipsRunning = true;
  lastTipsDay = day;
  try {
    console.info("[release-tips]", await runReleaseTipsJob(prisma));
  } catch (error) {
    console.error("[release-tips] run failed", error);
  }
  // Approved masters still not released: one reminder each; old chat masters are tidied up.
  try {
    console.info("[release-masters]", await runApprovedMasterReminders(prisma));
  } catch (error) {
    console.error("[release-masters] run failed", error);
  }
  // Monday streams summary in the cabinet bot (acts on Mondays only, once per artist a week).
  try {
    const digest = await runAppBotWeeklyDigest(prisma);
    if (digest.sent > 0) console.info("[tg-app-digest]", digest);
  } catch (error) {
    console.error("[tg-app-digest] run failed", error);
  } finally {
    tipsRunning = false;
  }
}

async function tickZvonko(day: string, hour: number) {
  if (zvonkoRunning || hour !== ZVONKO_AT_MOSCOW_HOUR || lastZvonkoDay === day) return;
  zvonkoRunning = true;
  lastZvonkoDay = day;
  try {
    console.info("[zvonko-links-nightly]", await runZvonkoLinkJob());
  } catch (error) {
    console.error("[zvonko-links-nightly] run failed", error);
  } finally {
    zvonkoRunning = false;
  }
}

function moscowParts(date: Date): { day: string; hour: number } {
  const shifted = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  return { day: shifted.toISOString().slice(0, 10), hour: shifted.getUTCHours() };
}

async function tick() {
  const { day, hour } = moscowParts(new Date());
  void tickZvonko(day, hour);
  void tickTips(day, hour);
  void tickPartners(day, hour);
  if (running || hour !== RUN_AT_MOSCOW_HOUR || lastRunDay === day) return;
  running = true;
  lastRunDay = day;
  try {
    const result = await runDailyPlatformLinkJob();
    console.info("[platform-links-daily]", result);
  } catch (error) {
    console.error("[platform-links-daily] run failed", error);
  } finally {
    running = false;
  }
}

/** Starts the daily release link search inside the app, once per server process. */
export function startPlatformLinksDailyTimer() {
  if (globalForTimer.platformLinksDailyTimer) return;
  const timer = setInterval(() => void tick(), CHECK_EVERY_MS);
  timer.unref?.();
  globalForTimer.platformLinksDailyTimer = timer;
  console.info(
    `[platform-links-daily] in-app schedule started, daily at ${RUN_AT_MOSCOW_HOUR}:00 Moscow (distributor links at ${ZVONKO_AT_MOSCOW_HOUR}:00, release tips at ${TIPS_AT_MOSCOW_HOUR}:00)`
  );
}

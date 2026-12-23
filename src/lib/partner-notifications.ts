import { deliverUserNotification, type UserNotificationEvent } from "@/lib/notification-delivery-service";
import { readNotificationSettings } from "@/lib/notification-settings";
import { toNotificationStorageId } from "@/lib/notification-storage-id";
import { prisma } from "@/lib/prisma";
import { appBotReplacesLoginBotMessage, sendAppBotUserNotification } from "@/lib/telegram-app-bot-notify";
import { getTelegramSendConfig, sendTelegramUserNotification } from "@/lib/telegram-notification-channel";

type PartnerNotification = Pick<UserNotificationEvent, "id" | "userId" | "title" | "message" | "href"> & {
  kind: "partner_request_confirmed" | "partner_showcase_review" | "partner_project_update" | "partner_api_access" | "partner_platform_release";
};

async function deliverTelegram(event: PartnerNotification): Promise<"sent" | "skipped" | "failed"> {
  const settings = await readNotificationSettings(prisma, event.userId);
  if (!settings.telegram) return "skipped";

  const appResult = await sendAppBotUserNotification(prisma, event);
  if (appResult !== "skipped" || appBotReplacesLoginBotMessage(event.kind)) return appResult;

  const config = getTelegramSendConfig();
  if (!config) return "skipped";
  const isLinked = await prisma.oauth_accounts.count({
    where: { user_id: event.userId, provider: "telegram" }
  });
  if (!isLinked) return "skipped";
  return await sendTelegramUserNotification(prisma, event, { config }) ? "sent" : "failed";
}

/** Call after the business transaction commits, with a stable event ID and cabinet-only details. */
export async function sendPartnerNotification(input: PartnerNotification): Promise<void> {
  const event = { ...input, id: toNotificationStorageId(`${input.kind}:${input.userId}:${input.id}`) };
  try {
    const reservation = await prisma.partner_notification_events.createMany({
      data: { id: event.id, state: "reserved" },
      skipDuplicates: true
    });
    if (!reservation.count) return;
  } catch {
    console.error("[partner-notifications] reservation failed", { id: event.id, kind: event.kind });
    return;
  }

  let state = "failed";
  let error: string | null = "delivery_pipeline_failed";
  try {
    await deliverUserNotification(prisma, {
      ...event, sendEmail: false, sendPush: false, sendVk: false, sendTelegram: false
    });
    const result = await deliverTelegram(event);
    state = result === "skipped" ? "cabinet_only" : result === "sent" ? "telegram_sent" : "telegram_failed";
    error = result === "failed" ? "telegram_delivery_failed" : null;
  } catch {
    console.error("[partner-notifications] delivery failed", { id: event.id, kind: event.kind });
  }

  try {
    await prisma.partner_notification_events.update({
      where: { id: event.id }, data: { state, error, completed_at: new Date() }
    });
  } catch {
    console.error("[partner-notifications] result recording failed", { id: event.id, kind: event.kind });
  }
}

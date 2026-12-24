import type { PrismaClient } from "@prisma/client";
import webpush from "web-push";

import { canReceiveAccountEmail } from "@/lib/account-security";
import { readNotificationSettings } from "@/lib/notification-settings";
import { toNotificationStorageId } from "@/lib/notification-storage-id";
import { sendDashboardEventEmail } from "@/lib/user-event-email";
import { getActivePartnerById } from "@/lib/partner-account";
import { getPartnerPlatformMember } from "@/lib/partner-platform";
import { isVkNotificationKind } from "@/lib/vk-messages";
import { appBotReplacesLoginBotMessage, sendAppBotUserNotification } from "@/lib/telegram-app-bot-notify";
import { isTelegramNotificationKind, sendTelegramUserNotification } from "@/lib/telegram-notification-channel";
import { sendVkUserNotification } from "@/lib/vk-notification-channel";

export interface UserNotificationEvent {
  id: string;
  userId: string;
  kind: string;
  title: string;
  message: string;
  href: string;
  sendEmail?: boolean;
  emailCta?: boolean;
  sendPush?: boolean;
  // VK direct message from the community; by default only the artist's own account events go there.
  sendVk?: boolean;
  // Telegram message from the login bot; by default every event about the artist's own cabinet.
  sendTelegram?: boolean;
  // A messenger (VK and Telegram) text and link, when the message there should differ from the cabinet one.
  vkMessage?: string;
  vkHref?: string;
  resetReadState?: boolean;
  sourceType?: string;
  sourceId?: string;
  deliveryKey?: string;
  /** A file for the email only (e.g. the quarter report PDF), built only when an email actually goes out. */
  emailAttachment?: () => Promise<{ filename: string; content: Buffer; contentType: string } | null>;
  /** The line about the attachment in the email; the default speaks of an act still to agree. */
  emailAttachmentNote?: string;
}

function configureWebPush(): boolean {
  const subject = process.env.WEB_PUSH_SUBJECT?.trim() || process.env.NEXTAUTH_URL?.trim();
  const publicKey = process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.WEB_PUSH_VAPID_PRIVATE_KEY?.trim();
  if (!subject || !publicKey || !privateKey) return false;
  webpush.setVapidDetails(subject.startsWith("mailto:") || subject.startsWith("http") ? subject : `mailto:${subject}`, publicKey, privateKey);
  return true;
}

async function sendPushNotifications(prisma: PrismaClient, event: UserNotificationEvent): Promise<void> {
  if (!configureWebPush()) return;
  const subscriptions = await prisma.push_subscriptions.findMany({
    where: { user_id: event.userId },
    select: { endpoint: true, p256dh: true, auth: true }
  });
  const payload = JSON.stringify({
    title: event.title,
    body: event.message,
    href: event.href,
    tag: event.id
  });

  await Promise.all(subscriptions.map(async (subscription) => {
    if (event.deliveryKey) {
      const delivery = await prisma.social_notification_push_deliveries.upsert({
        where: { outbox_id_endpoint: { outbox_id: event.deliveryKey, endpoint: subscription.endpoint } },
        create: { outbox_id: event.deliveryKey, endpoint: subscription.endpoint },
        update: {},
        select: { id: true, delivered_at: true }
      });
      if (delivery.delivered_at) return;
    }
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth }
      }, payload);
      if (event.deliveryKey) {
        await prisma.social_notification_push_deliveries.update({
          where: { outbox_id_endpoint: { outbox_id: event.deliveryKey, endpoint: subscription.endpoint } },
          data: { delivered_at: new Date(), attempt_count: { increment: 1 }, last_error: null }
        });
      }
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await prisma.push_subscriptions.deleteMany({ where: { endpoint: subscription.endpoint } });
        if (event.deliveryKey) {
          await prisma.social_notification_push_deliveries.update({
            where: { outbox_id_endpoint: { outbox_id: event.deliveryKey, endpoint: subscription.endpoint } },
            data: { delivered_at: new Date(), attempt_count: { increment: 1 }, last_error: `subscription removed (${statusCode})` }
          });
        }
        return;
      }
      if (event.deliveryKey) {
        await prisma.social_notification_push_deliveries.update({
          where: { outbox_id_endpoint: { outbox_id: event.deliveryKey, endpoint: subscription.endpoint } },
          data: { attempt_count: { increment: 1 }, last_error: String(error).slice(0, 4_000) }
        });
      }
      throw error;
    }
  }));
}

async function labelBrandFor(prisma: PrismaClient, userId: string): Promise<{ partnerId: string; rebrand: (value: string) => string } | null> {
  const member = await getPartnerPlatformMember(prisma, userId).catch(() => null);
  if (!member) return null;
  const partner = await getActivePartnerById(prisma, member.partnerId).catch(() => null);
  if (!partner) return null;
  return { partnerId: partner.id, rebrand: (value: string) => value.replace(/ICE\s?CREAM\s?MUSIC|ICECREAMMUSIC|Ice Cream Music|IceCreamMusic/gu, partner.brandName) };
}

/** A label's artist hears from the label's own bot, if the label has one and he linked it. */
async function sendLabelBotNotification(prisma: PrismaClient, partnerId: string, event: UserNotificationEvent): Promise<void> {
  const { sendLabelBotMessage } = await import("@/lib/partner-platform-telegram");
  const { labelBaseUrlFor } = await import("@/lib/partner-platform-mail");
  const base = await labelBaseUrlFor(partnerId).catch(() => null);
  const url = base && event.href.startsWith("/") ? `${base}${event.href}` : null;
  await sendLabelBotMessage(prisma, { partnerId, userId: event.userId, text: `${event.title}\n\n${event.message}`, url }).catch((error) => {
    console.error("[notification-delivery] label bot failed", { eventId: event.id, error });
  });
}

/** What happened to the email copy: sent, failed to send, or not wanted / no address. */
export type NotificationEmailOutcome = "sent" | "failed" | "off";

export async function deliverUserNotification(
  prisma: PrismaClient,
  event: UserNotificationEvent
): Promise<{ email: NotificationEmailOutcome }> {
  let email: NotificationEmailOutcome = "off";
  // An artist of a label platform: the label's name in place of ours, and no messages from our bots.
  const label = await labelBrandFor(prisma, event.userId);
  const viaLabelBot = Boolean(label) && (event.sendTelegram ?? isTelegramNotificationKind(event.kind));
  if (label) {
    event = {
      ...event,
      title: label.rebrand(event.title),
      message: label.rebrand(event.message),
      sendVk: false,
      sendTelegram: false,
      // Our files carry our name: a label's artist never gets them.
      emailAttachment: undefined
    };
  }
  const storageId = toNotificationStorageId(event.id);
  await prisma.ai_user_notifications.upsert({
    where: { id: storageId },
    create: {
      id: storageId,
      user_id: event.userId,
      kind: event.kind,
      title: event.title,
      message: event.message,
      cta_label: "Открыть",
      cta_href: event.href,
      source_type: event.sourceType ?? null,
      source_id: event.sourceId ?? null
    },
    update: {
      kind: event.kind,
      title: event.title,
      message: event.message,
      cta_label: "Открыть",
      cta_href: event.href,
      source_type: event.sourceType ?? null,
      source_id: event.sourceId ?? null,
      ...(event.resetReadState
        ? { read_at: null, created_at: new Date() }
        : {})
    }
  });

  const wantsEmail = event.sendEmail !== false;
  const wantsVk = event.sendVk ?? isVkNotificationKind(event.kind);
  const wantsTelegram = event.sendTelegram ?? isTelegramNotificationKind(event.kind);
  // The artist's channel switches in the profile; the cabinet bell above always gets the event.
  const settings = wantsEmail || wantsVk || wantsTelegram
    ? await readNotificationSettings(prisma, event.userId).catch((error) => {
        console.error("[notification-delivery] settings unavailable", error);
        return { email: true, vk: true, telegram: true };
      })
    : null;

  const user = wantsEmail && settings?.email
    ? await prisma.user.findUnique({
        where: { id: event.userId },
        select: { email: true, name: true }
      })
    : null;

  const deliveries: Promise<unknown>[] = [];
  // Never to the .invalid placeholder addresses of sign-ins without an email.
  if (user && canReceiveAccountEmail(user.email)) {
    const attach = event.emailAttachment;
    deliveries.push((async () => {
      const attachment = attach
        ? await attach().catch((error) => {
            console.error("[notification-delivery] attachment failed, sending without it", error);
            return null;
          })
        : null;
      const ok = await sendDashboardEventEmail({
        to: user.email,
        userName: user.name,
        title: event.title,
        message: event.message,
        href: event.href,
        includeCta: event.emailCta,
        attachments: attachment ? [attachment] : undefined,
        attachmentNote: event.emailAttachmentNote
      });
      email = ok ? "sent" : "failed";
    })());
  }
  if (event.sendPush !== false) {
    deliveries.push(sendPushNotifications(prisma, event));
  }
  if (wantsVk && settings?.vk) {
    deliveries.push(sendVkUserNotification(prisma, event));
  }
  if (wantsTelegram && settings?.telegram) {
    // The cabinet bot (Mini App) sends it with an "open in the cabinet" button; when it is the same bot as
    // the login bot, its message replaces the plain text one.
    if (!appBotReplacesLoginBotMessage(event.kind)) deliveries.push(sendTelegramUserNotification(prisma, event));
    deliveries.push(sendAppBotUserNotification(prisma, event));
  }
  if (label && viaLabelBot) deliveries.push(sendLabelBotNotification(prisma, label.partnerId, event));
  await Promise.all(deliveries);
  return { email };
}

export async function deliverUserNotificationSafely(
  prisma: PrismaClient,
  event: UserNotificationEvent
): Promise<{ email: NotificationEmailOutcome }> {
  try {
    return await deliverUserNotification(prisma, event);
  } catch (error) {
    console.error("[notification-delivery] failed", { eventId: event.id, userId: event.userId, error });
    return { email: "failed" };
  }
}

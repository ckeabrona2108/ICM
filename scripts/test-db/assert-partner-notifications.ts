import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { assertSocialTestDatabaseUrl } from "./social-test-db-policy.mjs";
import { toNotificationStorageId } from "../../src/lib/notification-storage-id";

test("partner notices respect channel settings and reserve a Telegram send once", async (t) => {
  const target = assertSocialTestDatabaseUrl(process.env.SOCIAL_TEST_DATABASE_URL);
  assert.equal(process.env.E2E_DISPOSABLE_DATABASE, "1");
  assert.equal(process.env.DATABASE_URL, target.url);
  assert.equal(process.env.DIRECT_URL, target.url);

  const telegramTestEnv = {
    TELEGRAM_APP_BOT_TOKEN: "12345:showcase-test-token",
    TELEGRAM_APP_BOT_USERNAME: "IcMShowcaseTestBot",
    TELEGRAM_LOGIN_BOT_TOKEN: "12345:showcase-test-token",
    TELEGRAM_LOGIN_BOT_USERNAME: "IcMShowcaseTestBot",
    TELEGRAM_API_BASE: "https://telegram.example.test",
    TELEGRAM_RELAY_SECRET: "",
    TELEGRAM_APP_BASE_URL: "https://www.icecreammusic.example.test"
  };
  for (const [name, value] of Object.entries(telegramTestEnv)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  const telegramCalls: { url: string; body: Record<string, unknown> }[] = [];
  let telegramStatus = 200;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    telegramCalls.push({ url: String(url), body });
    return new Response(null, { status: telegramStatus });
  });

  const { prisma } = await import("../../src/lib/prisma");
  const { sendPartnerNotification } = await import("../../src/lib/partner-notifications");
  const userId = randomUUID();
  const providerAccountId = randomUUID();
  const eventIds: string[] = [];
  const kind = "partner_request_confirmed";
  const event = {
    kind, userId,
    title: "Новая заявка",
    message: "Подтверждённая заявка доступна в кабинете.",
    href: "/dashboard/partner/requests"
  } as const;
  const idFor = (id: string) => {
    const storageId = toNotificationStorageId(`${kind}:${userId}:${id}`);
    eventIds.push(storageId);
    return storageId;
  };

  try {
    await prisma.user.create({ data: { id: userId, name: "Notification fixture", email: `${userId}@example.test` } });
    await prisma.oauth_accounts.create({
      data: { user_id: userId, provider: "telegram", provider_account_id: providerAccountId }
    });
    const sentId = idFor("confirm-1");
    const notification = { ...event, id: "confirm-1" };
    await Promise.all([sendPartnerNotification(notification), sendPartnerNotification(notification)]);
    assert.equal(telegramCalls.length, 1);
    assert.equal(telegramCalls[0].url, "https://telegram.example.test/bot12345:showcase-test-token/sendMessage");
    assert.equal(telegramCalls[0].body.chat_id, providerAccountId);
    assert.match(JSON.stringify(telegramCalls[0].body.reply_markup), /\/tg\?to=%2Fdashboard%2Fpartner%2Frequests/u);
    assert.equal((await prisma.partner_notification_events.findUnique({ where: { id: sentId } }))?.state, "telegram_sent");
    assert.equal(await prisma.ai_user_notifications.count({ where: { user_id: userId, kind } }), 1);

    await prisma.user_notification_settings.create({ data: { user_id: userId, telegram: false } });
    const skippedId = idFor("confirm-2");
    await sendPartnerNotification({ ...event, id: "confirm-2" });
    assert.equal(telegramCalls.length, 1);
    assert.equal((await prisma.partner_notification_events.findUnique({ where: { id: skippedId } }))?.state, "cabinet_only");
    assert.equal(await prisma.ai_user_notifications.count({ where: { user_id: userId, kind } }), 2);

    await prisma.user_notification_settings.update({ where: { user_id: userId }, data: { telegram: true } });
    telegramStatus = 503;
    const failedId = idFor("confirm-3");
    await sendPartnerNotification({ ...event, id: "confirm-3" });
    await sendPartnerNotification({ ...event, id: "confirm-3" });
    assert.equal(telegramCalls.length, 2);
    const failure = await prisma.partner_notification_events.findUnique({ where: { id: failedId } });
    assert.equal(failure?.state, "telegram_failed");
    assert.equal(failure?.error, "telegram_delivery_failed");
    assert.ok(failure?.completed_at);
    assert.equal(await prisma.ai_user_notifications.count({ where: { user_id: userId, kind } }), 3);
  } finally {
    await prisma.partner_notification_events.deleteMany({ where: { id: { in: eventIds } } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  }
});

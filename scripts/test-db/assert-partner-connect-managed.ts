import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";

import { assertSocialTestDatabaseUrl } from "./social-test-db-policy.mjs";

test("Managed bots: one-time pairing, expiry, other accounts ignored, never a token in the browser", async () => {
  const target = assertSocialTestDatabaseUrl(process.env.SOCIAL_TEST_DATABASE_URL);
  assert.equal(process.env.E2E_DISPOSABLE_DATABASE, "1");
  assert.equal(process.env.DATABASE_URL, target.url);
  Object.assign(process.env, {
    PARTNERS_V2_ENABLED: "true",
    PARTNER_CONNECT_TELEGRAM_ENABLED: "true",
    PARTNER_CONNECT_KEY: randomBytes(32).toString("base64"),
    PARTNER_CONNECT_ORIGIN: "https://connect.example.test",
    PARTNER_CONNECT_MANAGER_BOT: "icm_studio_maker_bot",
    PARTNER_CONNECT_MANAGER_TOKEN: "123456:" + "x".repeat(35),
    PARTNER_CONNECT_MANAGER_SECRET: "s".repeat(32),
    // Telegram is unreachable on purpose: no real request leaves the test.
    TELEGRAM_API_BASE: "https://127.0.0.1:9",
    TELEGRAM_RELAY_SECRET: "test"
  });
  const { prisma } = await import("../../src/lib/prisma");
  const { enablePartnerAccount } = await import("../../src/lib/partner-account");
  const { managedBotsEnabled, managedBotsReady, managerUpdate, startBotCreation, suggestedUsername } = await import("../../src/lib/connect/managed");

  assert.equal(managedBotsEnabled(), true);
  // Telegram does not confirm the manager bot here, so partners never see «Создать бота».
  assert.equal(await managedBotsReady(), false);
  assert.equal(suggestedUsername("northline"), "northline_bot");
  assert.equal(suggestedUsername("9-studio--msk"), "studio_msk_bot");
  assert.match(suggestedUsername("x"), /^x_studio_bot$/);

  const ids = [randomUUID(), randomUUID()];
  const [adminId, ownerId] = ids;
  const tgUser = 700000000 + Math.floor(Math.random() * 1000000);
  const rows = () => prisma.$queryRaw<{ telegram_user_id: bigint | null; used_at: Date | null }[]>`
    SELECT telegram_user_id, used_at FROM icecream.connect_bot_requests WHERE partner_id=${partnerId}::uuid ORDER BY created_at`;
  let partnerId = "";
  try {
    await prisma.user.createMany({ data: ids.map((id) => ({ id, email: `${id}@example.test`, name: "Managed", isAdmin: id === adminId, emailVerified: new Date() })) });
    const partner = await enablePartnerAccount(prisma, { userId: ownerId, adminId, input: { slug: `mb-${ownerId.slice(0, 8)}`, brandName: "Managed Studio" } });
    partnerId = partner.id;

    const url = new URL(await startBotCreation(partnerId));
    assert.equal(url.origin + url.pathname, "https://t.me/icm_studio_maker_bot");
    const start = url.searchParams.get("start")!;
    assert.match(start, /^mb_[\w-]{32}$/);
    const message = (from: number, text: string) => ({ update_id: 1, message: { message_id: 1, chat: { id: from, type: "private" }, from: { id: from, is_bot: false, first_name: "A" }, text } });

    // Wrong code, then the right one: only the right one pairs, and only once.
    await managerUpdate(message(tgUser, "/start mb_" + "a".repeat(32)));
    assert.equal((await rows())[0].telegram_user_id, null);
    await managerUpdate(message(tgUser, "/start " + start));
    assert.equal((await rows())[0].telegram_user_id, BigInt(tgUser));
    await managerUpdate(message(tgUser + 1, "/start " + start));
    assert.equal((await rows())[0].telegram_user_id, BigInt(tgUser));

    // A bot created by another Telegram account is not attached to this partner.
    const created = (user: number) => ({ update_id: 2, managed_bot: { user: { id: user, is_bot: false, first_name: "A" }, bot: { id: 999, is_bot: true, username: "x_bot", first_name: "X" } } });
    await managerUpdate(created(tgUser + 1));
    assert.equal((await rows())[0].used_at, null);
    // The paired account's bot claims the pairing once; Telegram being unreachable leaves no channel behind.
    await managerUpdate(created(tgUser));
    assert.ok((await rows())[0].used_at);
    const channels = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM icecream.connect_channels WHERE partner_id=${partnerId}::uuid`;
    assert.equal(channels[0].n, 0n);

    // Expired links do not pair.
    const late = new URL(await startBotCreation(partnerId)).searchParams.get("start")!;
    await prisma.$executeRaw`UPDATE icecream.connect_bot_requests SET expires_at=now()-interval '1 minute' WHERE partner_id=${partnerId}::uuid AND used_at IS NULL`;
    await managerUpdate(message(tgUser, "/start " + late));
    assert.equal((await rows())[1].telegram_user_id, null);
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  }
});

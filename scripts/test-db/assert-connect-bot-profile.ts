import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { test } from "node:test";

import { assertSocialTestDatabaseUrl } from "./social-test-db-policy.mjs";

// A fake Telegram on this machine (self-signed TLS): no request reaches the real Telegram.
// Run with BOT_PROFILE_TLS=<dir with key.pem, cert.pem> and NODE_TLS_REJECT_UNAUTHORIZED=0.
test("Bot avatar: JPEG only, multipart setMyProfilePhoto with the bot's own token, texts, remembered", async () => {
  const target = assertSocialTestDatabaseUrl(process.env.SOCIAL_TEST_DATABASE_URL);
  assert.equal(process.env.DATABASE_URL, target.url);
  const dir = process.env.BOT_PROFILE_TLS!;
  const calls: { path: string; secret: string | undefined; body: Buffer; type: string | undefined }[] = [];
  const server = createServer({ key: readFileSync(dir + "/key.pem"), cert: readFileSync(dir + "/cert.pem") }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      calls.push({ path: req.url!, secret: req.headers["x-relay-secret"] as string, body: Buffer.concat(chunks), type: req.headers["content-type"] });
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: true, result: true }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  Object.assign(process.env, {
    PARTNERS_V2_ENABLED: "true", PARTNER_CONNECT_TELEGRAM_ENABLED: "true",
    PARTNER_CONNECT_KEY: randomBytes(32).toString("base64"), PARTNER_CONNECT_ORIGIN: "https://connect.example.test",
    TELEGRAM_API_BASE: `https://127.0.0.1:${port}`, TELEGRAM_RELAY_SECRET: "relay-test"
  });
  const { prisma } = await import("../../src/lib/prisma");
  const { seal } = await import("../../src/lib/connect/providers");
  const { botTexts, brandBot, readBotProfiles } = await import("../../src/lib/connect/bot-profile");
  const id = randomUUID();
  const token = "987654:" + "t".repeat(35);
  const row = { id, channel: "telegram" as const, status: "connected", external_id: "987654", challenge: null, credentials: seal(id, { token, secret: "s" }) };
  try {
    const texts = botTexts("Northline Studio");
    assert.ok(texts.description.length <= 512 && texts.short.length <= 120);
    assert.match(texts.short, /Northline Studio/);
    assert.ok(botTexts("x".repeat(300)).short.length <= 120);

    await assert.rejects(brandBot(row, "Northline", Buffer.from("\x89PNG" + "x".repeat(200)), randomUUID()), /JPG/);
    await assert.rejects(brandBot({ ...row, channel: "vk" }, "Northline", Buffer.alloc(200), randomUUID()), /Telegram/);
    assert.equal(calls.length, 0);

    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(500)]);
    await brandBot(row, "Northline Studio", jpeg, randomUUID());
    assert.deepEqual(calls.map((c) => c.path.replace(token, "TOKEN")), [
      "/connect/botTOKEN/setMyProfilePhoto", "/connect/botTOKEN/setMyDescription", "/connect/botTOKEN/setMyShortDescription"
    ]);
    assert.ok(calls.every((c) => c.secret === "relay-test"));
    const photo = calls[0];
    assert.match(photo.type!, /^multipart\/form-data; boundary=/);
    assert.ok(photo.body.includes('{"type":"static","photo":"attach://avatar"}'));
    assert.ok(photo.body.includes(jpeg), "the JPEG bytes go through unchanged");
    assert.match(new URLSearchParams(calls[2].body.toString()).get("short_description")!, /Northline Studio/);
    assert.ok((await readBotProfiles([id])).get(id));
  } finally {
    await prisma.platform_settings.deleteMany({ where: { key: "connect_bot_profile:" + id } });
    await prisma.$disconnect();
    server.close();
  }
});

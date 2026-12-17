import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import type { Button, Incoming } from "../../src/lib/connect/types";
import { assertSocialTestDatabaseUrl } from "./social-test-db-policy.mjs";

test("Partner Connect: isolated channels, request links, messages, orders and master approval", async (t) => {
  const target = assertSocialTestDatabaseUrl(process.env.SOCIAL_TEST_DATABASE_URL);
  assert.equal(process.env.E2E_DISPOSABLE_DATABASE, "1");
  assert.notEqual(process.env.NODE_ENV, "production");
  assert.equal(process.env.DATABASE_URL, target.url);
  assert.equal(process.env.DIRECT_URL, target.url);

  Object.assign(process.env, {
    PARTNERS_V2_ENABLED: "true",
    PARTNER_CONNECT_TELEGRAM_ENABLED: "true",
    PARTNER_CONNECT_VK_ENABLED: "true",
    PARTNER_CONNECT_KEY: randomBytes(32).toString("base64"),
    PARTNER_CONNECT_ORIGIN: "https://connect.example.test",
    TELEGRAM_API_BASE: "https://127.0.0.1:9"
  });
  const { prisma } = await import("../../src/lib/prisma");
  const { enablePartnerAccount } = await import("../../src/lib/partner-account");
  const { issueLink, publicChannels } = await import("../../src/lib/connect/links");
  const { receiveExternal } = await import("../../src/lib/connect/incoming");
  const { act, conversations, detail } = await import("../../src/lib/connect/service");
  const { collectPartnerRaw, buildPartnerFacts } = await import("../../src/lib/legacy/metrics-partner");
  const { cloudWarning, downloadLimit } = await import("../../src/lib/connect/provider-events");

  const userIds = [randomUUID(), randomUUID(), randomUUID()];
  const [adminId, ownerId, otherId] = userIds;
  const suffix = ownerId.slice(0, 8);
  const telegram = randomUUID();
  const vk = randomUUID();
  const vkGroup = String(parseInt(suffix, 16) % 100000000 + 1);
  const { identity, seal, openFile, sendExternal } = await import("../../src/lib/connect/providers");
  const token = "123456:" + "x".repeat(35);
  const replies = new Map<string, unknown>([
    ["getMe", { ok: true, result: { id: 123456, is_bot: true, username: "test_bot" } }],
    ["groups.getTokenPermissions", { response: { permissions: [] } }],
    ["groups.getById", { response: { groups: [{ id: Number(vkGroup), screen_name: "group" }] } }],
    ["sendMessage", { ok: true, result: { message_id: 35 } }],
    ["messages.send", { response: 36 }],
    ["getFile", { ok: true, result: { file_path: "audio/demo.mp3", file_size: 1024 } }]
  ]);
  const downloads: PassThrough[] = [];
  t.mock.method(https, "request", (url: string, _options: unknown, callback: (stream: PassThrough) => void) => {
    const method = new URL(url).pathname.split("/").at(-1)!;
    const response = Object.assign(new PassThrough(), { statusCode: 200, headers: {} });
    if (method === "demo.mp3") downloads.push(response);
    else response.end(JSON.stringify(replies.get(method)));
    callback(response);
    return new PassThrough();
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  const incoming = (channelId: string, id: string, text: string, extra: Partial<Incoming> = {}) =>
    receiveExternal({ channelId, eventId: id, messageId: id, peer: "42", sender: "42", name: "Artist", text, ...extra }, true);

  try {
    await prisma.user.createMany({
      data: userIds.map((id) => ({
        id, email: `${id}@example.test`, name: "Connect test", isAdmin: id === adminId, emailVerified: new Date()
      }))
    });
    const owner = await enablePartnerAccount(prisma, {
      userId: ownerId, adminId, input: { slug: `connect-a-${suffix}`, brandName: "Studio A" }
    });
    const other = await enablePartnerAccount(prisma, {
      userId: otherId, adminId, input: { slug: `connect-b-${suffix}`, brandName: "Studio B" }
    });
    await prisma.$executeRaw`
      INSERT INTO icecream.connect_channels (id, partner_id, channel, status, external_id, username, challenge) VALUES
        (${telegram}::uuid, ${owner.id}::uuid, 'telegram', 'verifying', ${vkGroup}, 'connect_test_bot', '/start v_test'),
        (${vk}::uuid, ${other.id}::uuid, 'vk', 'verifying', ${vkGroup}, NULL, '/verify test')`;
    await assert.rejects(identity("telegram", "invalid"), /токен/);
    assert.equal((await identity("telegram", token)).username, "test_bot");
    await assert.rejects(identity("vk", token, vkGroup), /Сообщения/);
    replies.set("groups.getTokenPermissions", { response: { permissions: [{ name: "messages", setting: 1 }] } });
    await assert.rejects(identity("vk", token, "0"), /не совпадает/);
    assert.equal((await identity("vk", token, vkGroup)).externalId, vkGroup);
    assert.equal((await identity("vk", token)).externalId, vkGroup);
    for (const id of [telegram, vk]) {
      await prisma.$executeRaw`UPDATE icecream.connect_channels SET credentials=${seal(id, { token, secret: "test", confirmationCode: "verify" })}
        WHERE id=${id}::uuid`;
    }
    const { POST } = await import("../../src/app/api/connect/hook/[id]/route");
    const hook = (id: string, data: unknown, secret = "test") => POST(
      new Request("https://connect.example.test/api/connect/hook/" + id, {
        method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(data)
      }), { params: Promise.resolve({ id }) }
    );
    const message = { message_id: 1, chat: { type: "private", id: 42 }, from: { id: 42, is_bot: false, first_name: "Test" } };
    const check = { update_id: 1, message: { ...message, text: "/start v_test" } };
    assert.equal((await hook(telegram, check, "wrong")).status, 403);
    await hook(telegram, { ...check, message: { ...message, text: "wrong" } });
    const confirmation = { group_id: Number(vkGroup), type: "confirmation", secret: "test" };
    assert.equal((await hook(vk, { ...confirmation, secret: "wrong" })).status, 403);
    assert.equal(await (await hook(vk, confirmation)).text(), "verify");
    assert.deepEqual(await publicChannels(owner.id), []);
    assert.deepEqual(await publicChannels(other.id), []);
    assert.equal((await hook(telegram, check)).status, 200);
    assert.equal((await hook(vk, { ...confirmation, type: "message_new", event_id: "verify",
      object: { message: { id: 1, peer_id: 42, from_id: 42, text: "/verify test" } }
    })).status, 200);
    assert.deepEqual(await publicChannels(owner.id), [{ channel: "telegram", url: "https://t.me/connect_test_bot" }]);
    assert.deepEqual(await publicChannels(other.id), [{ channel: "vk", url: `https://vk.me/club${vkGroup}` }]);
    assert.equal(await sendExternal(telegram, "42", "Reply"), "35");
    assert.equal(await sendExternal(vk, "42", "Reply"), "36");

    // Same user, message and event identifiers on independent channels.
    await Promise.all([
      incoming(telegram, "1", "First mix"), incoming(telegram, "1", "First mix"), incoming(vk, "1", "VK mix")
    ]);
    const chats = await conversations(owner.id);
    assert.deepEqual(chats.map((chat) => chat.channel), ["telegram"]);
    const contactId = chats[0].id;
    const read = () => detail(owner.id, contactId);
    const vkChats = await conversations(other.id);
    assert.deepEqual(vkChats.map((chat) => chat.channel), ["vk"]);
    assert.notEqual(vkChats[0].id, contactId);
    assert.equal((await read()).messages.filter((message) => message.kind === "in").length, 1);
    await assert.rejects(detail(other.id, contactId));
    await assert.rejects(act(other.id, { action: "send", contactId, body: "Wrong tenant" }, true));
    await incoming(telegram, "2", "Revised mix", { edited: true, messageId: "1" });
    assert.deepEqual((await read()).messages.filter((m) => m.kind === "in").map((m) => m.body), ["Revised mix"]);

    const requestId = randomUUID();
    await prisma.partner_requests.create({
      data: {
        id: requestId, partner_id: owner.id, client_name: "Guest", client_email: `guest-${suffix}@example.test`,
        description: "Mix the single", details: "", budget: "", status: "new", ip_digest: "0".repeat(64),
        dedup_digest: "0".repeat(64), code_expires_at: new Date(), confirmed_at: new Date()
      }
    });
    assert.equal(await issueLink(requestId, "vk"), null);
    const link = await issueLink(requestId, "telegram");
    assert.ok(link);
    assert.equal(new URL(link.url).searchParams.get("start"), link.code);
    await incoming(vk, "3", link.code);
    assert.equal((await detail(other.id, vkChats[0].id)).orders.length, 0);
    await prisma.$executeRaw`UPDATE icecream.connect_links SET expires_at = now() - interval '1 minute'
      WHERE request_id = ${requestId}::uuid`;
    await incoming(telegram, "3", "/start " + link.code);
    assert.equal((await read()).orders.length, 0);
    await prisma.$executeRaw`UPDATE icecream.connect_links SET expires_at = now() + interval '1 minute'
      WHERE request_id = ${requestId}::uuid`;
    await incoming(telegram, "4", "/start " + link.code);
    assert.deepEqual((await read()).orders.map((order) => order.requestId), [requestId]);
    await incoming(telegram, "5", "/start " + link.code);
    const linked = await read();
    assert.deepEqual(linked.orders.map((order) => order.requestId), [requestId]);
    const orderId = linked.orders[0].id;
    const request = () => prisma.partner_requests.findUniqueOrThrow({
      where: { id: requestId }, select: { status: true, client_user_id: true }
    });
    assert.deepEqual(await request(), { status: "reviewing", client_user_id: null });

    // Sent from the showcase with Telegram and no email: no code, the bot start confirms it.
    const chatRequest = randomUUID();
    const emailRequest = randomUUID();
    await prisma.partner_requests.createMany({
      data: [chatRequest, emailRequest].map((id, index) => ({
        id, partner_id: owner.id, client_name: "Chat guest", client_email: index ? `wait-${suffix}@example.test` : "",
        description: "Beat for a single", details: "", budget: "", ip_digest: "0".repeat(64),
        dedup_digest: String(index + 1).repeat(64), code_expires_at: new Date(Date.now() + 15 * 60_000),
        code_digest: index ? "c".repeat(64) : null
      }))
    });
    assert.equal(await issueLink(emailRequest, "telegram"), null, "an email request still needs its code");
    const chatLink = await issueLink(chatRequest, "telegram");
    assert.ok(chatLink);
    const pending = await prisma.partner_requests.findUniqueOrThrow({ where: { id: chatRequest }, select: { confirmed_at: true, status: true } });
    assert.deepEqual(pending, { confirmed_at: null, status: "awaiting_email" });
    await incoming(telegram, "chat-1", "/start " + chatLink.code, { peer: "77", sender: "77", name: "Chat guest" });
    const opened = await prisma.partner_requests.findUniqueOrThrow({
      where: { id: chatRequest }, select: { status: true, confirmed_at: true, history: { select: { status: true } } }
    });
    assert.equal(opened.status, "reviewing");
    assert.ok(opened.confirmed_at);
    assert.deepEqual(opened.history.map((row) => row.status), ["reviewing"]);
    await prisma.$executeRaw`UPDATE icecream.partner_requests SET created_at = now() - interval '20 minutes' WHERE id = ${emailRequest}::uuid`;
    await act(owner.id, { action: "status", contactId, orderId, status: "in_progress" }, true);
    assert.deepEqual(await request(), { status: "project", client_user_id: null });
    await assert.rejects(act(owner.id, { action: "status", contactId, orderId, status: "completed" }, true));

    await act(owner.id, {
      action: "create", contactId, title: "Second single", service: "Mix", description: "Instrumental",
      currency: "RUB", price: 2500, deadline: null
    }, true);
    const both = await read();
    assert.equal(both.orders.length, 2);
    const second = both.orders.find((order) => order.id !== orderId);
    assert.ok(second);
    await act(owner.id, { action: "select", contactId, orderId: second.id }, true);
    await incoming(telegram, "6", "Second track");
    assert.equal((await read()).messages.find((m) => m.body === "Second track")?.orderId, second.id);
    await act(owner.id, { action: "select", contactId, orderId }, true);
    assert.equal((await read()).activeOrderId, orderId);
    await act(owner.id, { action: "note", contactId, orderId, body: "Private note" }, true);
    await act(owner.id, { action: "send", contactId, orderId, body: "Public reply" }, true);
    const chat = await read();
    assert.deepEqual(chat.messages.filter((m) => m.body === "Private note").map((m) => m.kind), ["note"]);
    assert.ok(chat.messages.some((m) => m.kind === "out" && m.state === "queued" && m.body === "Public reply"));

    const attachment = { fileId: "provider-ref", mime: "audio/mpeg", name: "demo.mp3", size: 1024 };
    await incoming(telegram, "demo", "", { attachment });
    await incoming(telegram, "retry", "", { attachment, messageId: "demo" });
    const stored = await prisma.$queryRaw<{ attachment: unknown }[]>`
      SELECT attachment FROM icecream.connect_messages WHERE contact_id=${contactId}::uuid AND attachment IS NOT NULL`;
    assert.deepEqual(stored, [{ attachment }]);
    assert.equal(downloads.length, 0);
    const streams = await Promise.all(Array.from({ length: 4 }, () => openFile(telegram, attachment.fileId, attachment.size)));
    await assert.rejects(openFile(telegram, attachment.fileId, attachment.size), /Одновременно/);
    assert.equal(downloads.length, 4);
    for (const download of downloads) download.end(Buffer.alloc(1024));
    for (const stream of streams) assert.equal((await new Response(stream).arrayBuffer()).byteLength, 1024);
    assert.deepEqual((await read()).messages.flatMap(m => m.attachment ? [m.attachment] : []),
      [{ mime: attachment.mime, name: attachment.name, size: attachment.size }]);
    await incoming(telegram, "7", "", {
      attachment: { fileId: "large", mime: "audio/wav", name: "large.wav", size: downloadLimit + 1 }
    });
    const large = await read();
    assert.ok(large.messages.some((m) => m.kind === "out" && m.body.includes(cloudWarning)));
    assert.ok(!large.messages.some((m) => m.attachment?.name === "large.wav"));

    const category = "Финальный мастер";
    const url = "https://drive.google.com/file/d/example/view";
    const material = { action: "material", contactId, orderId, title: "Mix", category, comment: "", url } as const;
    await assert.rejects(act(owner.id, { ...material, url: "javascript:alert(1)" }, true));
    await act(owner.id, material, true);
    const [master] = await prisma.$queryRaw<{ id: string; url: string; version: number }[]>`
      SELECT id, url, version FROM icecream.connect_materials WHERE order_id = ${orderId}::uuid AND category = ${category}`;
    assert.equal(master.url, url);
    assert.equal(master.version, 1);
    await act(owner.id, { action: "status", contactId, orderId, status: "ready" }, true);
    await act(owner.id, { action: "approve", contactId, orderId, materialId: master.id }, true);
    const prompts = await prisma.$queryRaw<{ buttons: Button[] }[]>`
      SELECT buttons FROM icecream.connect_messages WHERE kind = 'out' AND order_id = ${orderId}::uuid
        AND buttons IS NOT NULL AND state = 'queued'`;
    const callback = prompts.flatMap((m) => m.buttons).find((b) => b.data?.startsWith("approve_"))?.data;
    assert.ok(callback);
    await incoming(vk, "8", callback);
    assert.equal((await read()).orders.find((order) => order.id === orderId)?.approvedMaterialId, null);
    await incoming(telegram, "8", callback, { messageId: "callback-8" });
    const [approved] = await prisma.$queryRaw<{ status: string; approved_material_id: string; approved_at: Date }[]>`
      SELECT status, approved_material_id, approved_at FROM icecream.connect_orders WHERE id = ${orderId}::uuid`;
    assert.equal(approved.status, "approved");
    assert.equal(approved.approved_material_id, master.id);
    assert.ok(approved.approved_at);
    assert.equal((await read()).orders.find((order) => order.id === second.id)?.approvedMaterialId, null);
    const facts = async () => {
      const raw = await collectPartnerRaw(prisma, owner.id);
      assert.ok(raw);
      return buildPartnerFacts(raw, new Date());
    };
    const beforeCompletion = await facts();
    assert.equal(beforeCompletion.get("partner.masters_approved")?.value, 1);
    assert.equal(beforeCompletion.get("partner.orders_completed")?.value, 0);
    await act(owner.id, { action: "status", contactId, orderId, status: "completed" }, true);
    assert.deepEqual(await request(), { status: "completed", client_user_id: null });
    const completed = await facts();
    assert.equal(completed.get("partner.orders_completed")?.value, 1);
    assert.equal(completed.get("partner.projects_completed")?.value, 1);

    // From studio to release: the client asks the studio, the draft lands on the studio's account.
    const { claimRelease } = await import("../../src/lib/connect/release");
    await assert.rejects(act(owner.id, { action: "studio_draft", contactId, orderId }, true));
    await act(owner.id, { action: "release", contactId, orderId }, true);
    const [offer] = await prisma.$queryRaw<{ buttons: Button[] }[]>`
      SELECT buttons FROM icecream.connect_messages WHERE order_id=${orderId}::uuid AND kind='out'
        AND buttons::text LIKE '%studio_%' ORDER BY created_at DESC LIMIT 1`;
    const studioButton = offer.buttons.find((b) => b.data?.startsWith("studio_"))?.data;
    const selfUrl = offer.buttons.find((b) => b.url)?.url;
    assert.ok(studioButton && selfUrl);
    await incoming(vk, "9", studioButton);
    assert.equal((await read()).orders.find((o) => o.id === orderId)?.studioRequested, false);
    await incoming(telegram, "9", studioButton, { messageId: "callback-9" });
    await incoming(telegram, "10", studioButton, { messageId: "callback-10" });
    const requested = (await read()).orders.find((o) => o.id === orderId);
    assert.equal(requested?.studioRequested, true);
    assert.equal((await read()).messages.filter((m) => m.body === "Клиент просит выпустить трек через студию").length, 1);
    await assert.rejects(act(other.id, { action: "studio_draft", contactId, orderId }, true));
    const { releaseId } = await act(owner.id, { action: "studio_draft", contactId, orderId }, true);
    assert.ok(releaseId);
    assert.equal((await act(owner.id, { action: "studio_draft", contactId, orderId }, true)).releaseId, releaseId);
    const draft = await prisma.release.findUnique({ where: { id: releaseId }, select: { userId: true } });
    assert.equal(draft?.userId, ownerId);
    assert.equal((await read()).orders.find((o) => o.id === orderId)?.releaseId, releaseId);
    // Self-release is closed once the studio has the track.
    assert.equal(await claimRelease(new URL(selfUrl).hash.slice(1), otherId, "status"), null);

    await prisma.$executeRaw`UPDATE icecream.connect_channels SET status = 'disconnected' WHERE id = ${telegram}::uuid`;
    assert.deepEqual(await publicChannels(owner.id), []);
    await assert.rejects(act(owner.id, { action: "send", contactId, body: "Offline" }, true));
    assert.equal((await conversations(owner.id))[0].connected, false);
    assert.ok((await read()).messages.some((m) => m.body === "Private note"));
  } finally {
    await prisma.release.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  }
});

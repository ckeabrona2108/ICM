import assert from "node:assert/strict";
import test from "node:test";

import { readImageDimensions } from "@/lib/image-dimensions";
import {
  buildShareResults,
  evaluateCover,
  formatHomeSummary,
  handleAppBotUpdate,
  SUPPORT_PROMPT_TITLE,
  ticketIdFromMessage,
  type AppBotDeps
} from "@/lib/telegram-app-bot";
import { buildAppBotDigestText } from "@/lib/telegram-app-bot-digest";
import { buildAppBotNotification, cabinetPathOf, isAppBotNotificationKind } from "@/lib/telegram-app-bot-notify";
import { resolveMiniAppDestination } from "@/lib/telegram-mini-app-destinations";

const TICKET = "0a1b2c3d-1111-4222-8333-444455556666";
const PRIVATE = { id: 5, type: "private" };

function makeDeps(calls: string[], options: { linked?: boolean; ticketStatus?: "sent" | "closed" } = {}): AppBotDeps {
  return {
    miniAppUrl: (to) => `https://www.icecreammusic.net/tg?to=${to}`,
    findUserByTelegram: async () => (options.linked === false ? null : { id: "user-1", name: "Иван" }),
    listRecentReleases: async () => ({ releases: [], drafts: 0 }),
    listSmartLinks: async () => [],
    getBalance: async () => null,
    getHomeSummary: async () => ({
      lastRelease: { title: "Лёд", artist: "Иван", statusLabel: "⏳ На модерации", upc: null },
      available: 2500,
      openTickets: 1
    }),
    sendSupportMessage: async (userId, ticketId, text) => {
      calls.push(`message:${userId}:${ticketId}:${text}`);
      return options.ticketStatus ?? "sent";
    },
    openSupportTicket: async (userId, text) => {
      calls.push(`ticket:${userId}:${text}`);
      return { id: TICKET };
    },
    checkCover: async (file) => {
      calls.push(`cover:${file.file_id}`);
      return evaluateCover({ dims: { format: "jpeg", width: 3000, height: 3000 }, sizeBytes: 2_000_000 });
    },
    listShareCards: async () => [
      { id: "r1", title: "Лёд", artist: "Иван", url: "https://icecreammusic.net/l/abc", coverUrl: "https://x.test/c.jpg" },
      { id: "r2", title: "Огонь", artist: "Пётр", url: "https://icecreammusic.net/l/def", coverUrl: null }
    ]
  };
}

test("/career shows authorized Legacy progress only for the linked cabinet", async () => {
  const calls: string[] = [];
  const getCareer: AppBotDeps["getCareer"] = async (id) => {
    calls.push(id);
    return { text: "Уровень 4 · 2 000 XP", url: "https://icecreammusic.net/tg?to=career" };
  };
  const input = { message: { message_id: 1, chat: PRIVATE, from: { id: 5 }, text: "/career" } };
  const guest = await handleAppBotUpdate(input, { ...makeDeps([], { linked: false }), getCareer });
  assert.doesNotMatch(String(guest?.text), /2 000 XP/u);
  assert.deepEqual(calls, []);
  const signedIn = await handleAppBotUpdate(input, { ...makeDeps([]), getCareer });
  assert.match(String(signedIn?.text), /2 000 XP/u);
  assert.deepEqual(calls, ["user-1"]);
});

test("plain text offers to send it to support; the button sends the replied text as a ticket", async () => {
  const calls: string[] = [];
  const offer = await handleAppBotUpdate({ message: { message_id: 10, chat: PRIVATE, from: { id: 5 }, text: "Где мой релиз?" } }, makeDeps(calls));
  assert.match(String(offer?.text), /Отправить это сообщение в поддержку/u);
  assert.deepEqual(offer?.reply_parameters, { message_id: 10, allow_sending_without_reply: true });
  assert.equal(calls.length, 0);

  const sent = await handleAppBotUpdate(
    {
      callback_query: {
        id: "q",
        from: { id: 5 },
        data: "support_send",
        message: { message_id: 11, chat: PRIVATE, reply_to_message: { message_id: 10, text: "Где мой релиз?" } }
      }
    },
    makeDeps(calls)
  );
  assert.deepEqual(calls, ["ticket:user-1:Где мой релиз?"]);
  assert.equal(sent?.method, "editMessageText");
  assert.match(String(sent?.text), /Обращение отправлено/u);
});

test("a reply to a support message continues that ticket; a closed one offers a new ticket", async () => {
  const calls: string[] = [];
  const replyTo = { message_id: 3, text: "Ответ поддержки", entities: [{ type: "text_link", url: `https://x.test/dashboard/support?ticket=${TICKET}` }] };
  const ok = await handleAppBotUpdate(
    { message: { message_id: 12, chat: PRIVATE, from: { id: 5 }, text: "Спасибо!", reply_to_message: replyTo } },
    makeDeps(calls)
  );
  assert.deepEqual(calls, [`message:user-1:${TICKET}:Спасибо!`]);
  assert.match(String(ok?.text), /Отправили в поддержку/u);

  const closed = await handleAppBotUpdate(
    { message: { message_id: 13, chat: PRIVATE, from: { id: 5 }, text: "Ещё вопрос", reply_to_message: replyTo } },
    makeDeps([], { ticketStatus: "closed" })
  );
  assert.match(String(closed?.text), /уже закрыто/u);
});

test("the support prompt asks with force_reply and its answer opens a ticket", async () => {
  const calls: string[] = [];
  const prompt = await handleAppBotUpdate(
    { callback_query: { id: "q", from: { id: 5 }, data: "support_new", message: { message_id: 20, chat: PRIVATE } } },
    makeDeps(calls)
  );
  assert.deepEqual((prompt?.reply_markup as { force_reply?: boolean }).force_reply, true);
  await handleAppBotUpdate(
    {
      message: {
        message_id: 21,
        chat: PRIVATE,
        from: { id: 5 },
        text: "Не приходит код",
        reply_to_message: { message_id: 20, text: `${SUPPORT_PROMPT_TITLE}\n\nОпишите вопрос` }
      }
    },
    makeDeps(calls)
  );
  assert.deepEqual(calls, ["ticket:user-1:Не приходит код"]);
});

test("cover: a file is checked, a compressed photo gets a hint", async () => {
  const calls: string[] = [];
  const file = await handleAppBotUpdate(
    { message: { message_id: 30, chat: PRIVATE, from: { id: 5 }, document: { file_id: "F1", mime_type: "image/jpeg", file_size: 2_000_000 } } },
    makeDeps(calls)
  );
  assert.deepEqual(calls, ["cover:F1"]);
  assert.match(String(file?.text), /Обложка подходит/u);
  const photo = await handleAppBotUpdate({ message: { message_id: 31, chat: PRIVATE, from: { id: 5 }, photo: [{}] } }, makeDeps(calls));
  assert.match(String(photo?.text), /файлом/u);

  const bad = evaluateCover({ dims: { format: "png", width: 1000, height: 800 }, sizeBytes: 100 });
  assert.equal(bad.ok, false);
  assert.equal(bad.problems.length, 2);
  assert.equal(evaluateCover({ dims: null, sizeBytes: 1 }).ok, false);
});

test("image headers: PNG, GIF and JPEG sizes", () => {
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47], 0);
  png.set([0, 0, 0x0b, 0xb8, 0, 0, 0x0b, 0xb8], 16);
  assert.deepEqual(readImageDimensions(png), { format: "png", width: 3000, height: 3000 });
  const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x40, 0x01, 0xf0, 0x00]);
  assert.deepEqual(readImageDimensions(gif), { format: "gif", width: 320, height: 240 });
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x05, 0x78, 0x05, 0x78, 0x03, 0, 0, 0, 0, 0]);
  assert.deepEqual(readImageDimensions(jpeg), { format: "jpeg", width: 1400, height: 1400 });
  assert.equal(readImageDimensions(new Uint8Array([1, 2, 3])), null);
});

test("inline mode: cards filtered by the query; without a cabinet a connect button", async () => {
  const linked = await handleAppBotUpdate({ inline_query: { id: "iq", from: { id: 5 }, query: "огонь" } }, makeDeps([]));
  assert.equal(linked?.method, "answerInlineQuery");
  const results = linked?.results as Array<{ title: string; reply_markup: unknown }>;
  assert.equal(results.length, 1);
  assert.equal(results[0].title, "Пётр — Огонь");
  const none = await handleAppBotUpdate({ inline_query: { id: "iq", from: { id: 5 }, query: "" } }, makeDeps([], { linked: false }));
  assert.deepEqual((none?.button as { start_parameter: string }).start_parameter, "share");
  assert.equal(buildShareResults([], "").length, 0);
});

test("the main screen shows the latest release, money and open tickets", async () => {
  const menu = await handleAppBotUpdate({ message: { chat: PRIVATE, from: { id: 5 }, text: "/menu" } }, makeDeps([]));
  assert.match(String(menu?.text), /Иван — Лёд/u);
  assert.match(String(menu?.text), /Доступно к выводу: <b>2[\s ]?500/u);
  assert.match(String(menu?.text), /Открытых обращений: 1/u);
  assert.equal(formatHomeSummary({ lastRelease: null, available: null, openTickets: 0 }), "");
});

test("support notifications carry the ticket link that a reply is matched by", () => {
  const message = buildAppBotNotification(
    { kind: "support_reply", title: "Новый ответ поддержки", message: "Проверили <релиз>", href: `/dashboard/support?ticket=${TICKET}` },
    "https://www.icecreammusic.net"
  );
  assert.match(message.text, /Проверили &lt;релиз&gt;/u);
  const url = /href="([^"]+)"/u.exec(message.text)?.[1] ?? "";
  assert.equal(ticketIdFromMessage({ entities: [{ type: "text_link", url }] }), TICKET);
  assert.equal(isAppBotNotificationKind("release_approved"), false);
  assert.equal(isAppBotNotificationKind("payout_paid"), true);
  assert.equal(isAppBotNotificationKind("feed_like"), false);
  assert.equal(cabinetPathOf("https://evil.example/dashboard", "https://www.icecreammusic.net"), null);
  assert.equal(cabinetPathOf("/dashboard/finance", "https://www.icecreammusic.net"), "/dashboard/finance");
});

test("Mini App opens cabinet paths from notifications but nothing else", () => {
  assert.equal(resolveMiniAppDestination(`/dashboard/support?ticket=${TICKET}`), `/dashboard/support?ticket=${TICKET}`);
  assert.equal(resolveMiniAppDestination("//evil.example/x"), "/dashboard");
  assert.equal(resolveMiniAppDestination("/dashboard/../admin"), "/dashboard");
  assert.equal(resolveMiniAppDestination("/admin"), "/dashboard");
});

test("weekly digest shows streams and the best track, no money", () => {
  const text = buildAppBotDigestText({ streams: 12345, changePercent: 12.4, top: { title: "Лёд", artist: "Иван", streams: 8000 } });
  assert.match(text, /12[\s ]345/u);
  assert.match(text, /\+12%/u);
  assert.match(text, /Иван — Лёд/u);
  assert.doesNotMatch(text, /₽/u);
});

test("one bot for login and cabinet: no second plain-text copy of cabinet events", async () => {
  const { appBotReplacesLoginBotMessage } = await import("@/lib/telegram-app-bot-notify");
  const saved = { ...process.env };
  try {
    Object.assign(process.env, {
      TELEGRAM_APP_BOT_TOKEN: "111:same-token",
      TELEGRAM_APP_BOT_USERNAME: "icecreammusictrackbot",
      TELEGRAM_LOGIN_BOT_TOKEN: "111:same-token",
      TELEGRAM_LOGIN_BOT_USERNAME: "icecreammusictrackbot"
    });
    assert.equal(appBotReplacesLoginBotMessage("support_reply"), true);
    assert.equal(appBotReplacesLoginBotMessage("release_approved"), true);
    process.env.TELEGRAM_APP_BOT_TOKEN = "222:demo-token";
    process.env.TELEGRAM_APP_BOT_USERNAME = "icmtrackbot";
    assert.equal(appBotReplacesLoginBotMessage("support_reply"), false);
  } finally {
    process.env = saved;
  }
});

test("without a separate cabinet bot the artists' login bot is used, never the admin bot", async () => {
  const { getTelegramAppBotConfig, deriveAppBotWebhookSecret } = await import("@/lib/telegram-mini-app");
  const saved = { ...process.env };
  try {
    for (const key of ["TELEGRAM_APP_BOT_TOKEN", "TELEGRAM_APP_BOT_USERNAME", "TELEGRAM_APP_WEBHOOK_SECRET", "TELEGRAM_LOGIN_BOT_TOKEN", "TELEGRAM_LOGIN_BOT_USERNAME"]) {
      delete process.env[key];
    }
    process.env.TELEGRAM_BOT_TOKEN = "999:admin-bot";
    process.env.TELEGRAM_BOT_USERNAME = "icmmusicbot";
    assert.equal(getTelegramAppBotConfig(), null);
    process.env.TELEGRAM_LOGIN_BOT_TOKEN = "111:artist-bot";
    process.env.TELEGRAM_LOGIN_BOT_USERNAME = "icecreammusictrackbot";
    const config = getTelegramAppBotConfig();
    assert.equal(config?.botUsername, "icecreammusictrackbot");
    assert.equal(config?.webhookSecret, deriveAppBotWebhookSecret("111:artist-bot"));
    assert.match(config?.webhookSecret ?? "", /^[0-9a-f]{64}$/u);
  } finally {
    process.env = saved;
  }
});

test("the news channel is in the menu, on the not-linked screen and behind /news", async () => {
  const { NEWS_CHANNEL_URL } = await import("@/lib/telegram-app-bot");
  const buttons = (reply: unknown) =>
    JSON.stringify((reply as { reply_markup?: unknown } | null)?.reply_markup ?? null);
  const menu = await handleAppBotUpdate({ message: { message_id: 1, chat: PRIVATE, from: { id: 5 }, text: "/menu" } }, makeDeps([]));
  assert.ok(buttons(menu).includes(NEWS_CHANNEL_URL));
  const guest = await handleAppBotUpdate(
    { message: { message_id: 1, chat: PRIVATE, from: { id: 5 }, text: "/balance" } },
    makeDeps([], { linked: false })
  );
  assert.ok(buttons(guest).includes(NEWS_CHANNEL_URL));
  const news = await handleAppBotUpdate({ message: { message_id: 1, chat: PRIVATE, from: { id: 5 }, text: "/news" } }, makeDeps([]));
  assert.match(String(news?.text), /Новости ICECREAMMUSIC/u);
  assert.ok(buttons(news).includes("https://t.me/icecreammusicnews"));
});

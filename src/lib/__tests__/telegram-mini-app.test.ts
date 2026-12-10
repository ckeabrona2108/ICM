import assert from "node:assert/strict";
import test from "node:test";

import { formatReleaseStatusList, formatSmartLinks, handleAppBotUpdate, type AppBotDeps } from "@/lib/telegram-app-bot";
import {
  resolveMiniAppDestination,
  signInitData,
  TELEGRAM_INIT_DATA_MAX_AGE_SECONDS,
  verifyTelegramInitData
} from "@/lib/telegram-mini-app";

const BOT_TOKEN = "123456789:test-app-bot-token";
const NOW = new Date("2026-12-09T12:00:00Z");
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

function buildInitData(fields: Record<string, string>, token = BOT_TOKEN): string {
  const params = new URLSearchParams(fields);
  params.set("hash", signInitData(params, token));
  return params.toString();
}

const USER = JSON.stringify({ id: 777000123, first_name: "Иван", last_name: "Лёд", username: "ivan_ice" });

test("valid initData signs in the Telegram user", () => {
  const initData = buildInitData({ auth_date: String(NOW_SECONDS - 60), query_id: "AAE", user: USER, start_param: "new" });
  const check = verifyTelegramInitData(initData, BOT_TOKEN, NOW);
  assert.deepEqual(check, { ok: true, telegramUserId: "777000123", name: "Иван Лёд", username: "ivan_ice", startParam: "new" });
});

test("initData signed by another bot or edited is refused", () => {
  const other = buildInitData({ auth_date: String(NOW_SECONDS), user: USER }, "987654321:other-bot");
  assert.deepEqual(verifyTelegramInitData(other, BOT_TOKEN, NOW), { ok: false, reason: "bad_hash" });

  const good = buildInitData({ auth_date: String(NOW_SECONDS), user: USER });
  const edited = good.replace("777000123", "777000124");
  assert.deepEqual(verifyTelegramInitData(edited, BOT_TOKEN, NOW), { ok: false, reason: "bad_hash" });
});

test("old or malformed initData is refused", () => {
  const old = buildInitData({ auth_date: String(NOW_SECONDS - TELEGRAM_INIT_DATA_MAX_AGE_SECONDS - 1), user: USER });
  assert.deepEqual(verifyTelegramInitData(old, BOT_TOKEN, NOW), { ok: false, reason: "expired" });
  assert.deepEqual(verifyTelegramInitData("", BOT_TOKEN, NOW), { ok: false, reason: "malformed" });
  assert.deepEqual(verifyTelegramInitData(42, BOT_TOKEN, NOW), { ok: false, reason: "malformed" });
  const noUser = buildInitData({ auth_date: String(NOW_SECONDS) });
  assert.deepEqual(verifyTelegramInitData(noUser, BOT_TOKEN, NOW), { ok: false, reason: "malformed" });
});

test("Mini App destinations fall back to the dashboard", () => {
  assert.equal(resolveMiniAppDestination("new"), "/dashboard/releases/new");
  assert.equal(resolveMiniAppDestination("FINANCE"), "/dashboard/finance");
  assert.equal(resolveMiniAppDestination("https://evil.example"), "/dashboard");
  assert.equal(resolveMiniAppDestination("constructor"), "/dashboard");
  assert.equal(resolveMiniAppDestination(null), "/dashboard");
});

function deps(linked: boolean): AppBotDeps {
  return {
    miniAppUrl: (to) => `https://www.icecreammusic.net/tg?to=${to}`,
    findUserByTelegram: async () => (linked ? { id: "user-1", name: "Иван" } : null),
    listRecentReleases: async () => ({
      releases: [{ title: "Лёд <на> шее", artist: "Иван", statusLabel: "🎧 На площадках", upc: "1234567890123" }],
      drafts: 3
    }),
    listSmartLinks: async () => [
      { title: "Лёд", artist: "Иван", url: "https://icecreammusic.net/l/abc123" },
      { title: "jijo", artist: "ОЛЕГ", url: "https://icecreammusic.net/l/олег-jijo" }
    ],
    getBalance: async () => ({ available: 1250.5, onPayout: 0, awaitingConfirmation: 300 })
  };
}

const callback = (data: string) => ({
  callback_query: { id: "q", from: { id: 5 }, message: { message_id: 77, chat: { id: 5, type: "private" } }, data }
});

test("/start shows the menu; a linked cabinet is greeted by name", async () => {
  const fresh = await handleAppBotUpdate({ message: { chat: { id: 5, type: "private" }, from: { id: 5 }, text: "/start" } }, deps(false));
  assert.equal(fresh?.method, "sendMessage");
  assert.equal(fresh?.chat_id, 5);
  const keyboard = (fresh?.reply_markup as { inline_keyboard: Array<Array<Record<string, unknown>>> }).inline_keyboard;
  assert.deepEqual(keyboard[0]?.[0], { text: "🚀 Выпустить релиз", web_app: { url: "https://www.icecreammusic.net/tg?to=new" } });
  assert.deepEqual(keyboard[1]?.[0], { text: "💰 Баланс", callback_data: "balance" });

  const linked = await handleAppBotUpdate({ message: { chat: { id: 5, type: "private" }, from: { id: 5 }, text: "/start" } }, deps(true));
  assert.match(String(linked?.text), /С возвращением, Иван!/u);
});

test("the bot stays silent outside private chats", async () => {
  const reply = await handleAppBotUpdate(
    { message: { chat: { id: -100, type: "supergroup" }, from: { id: 5 }, text: "/start" } },
    deps(true)
  );
  assert.equal(reply, null);
});

test("menu buttons edit the same message: releases, escaped for HTML", async () => {
  const reply = await handleAppBotUpdate(callback("releases"), deps(true));
  assert.equal(reply?.method, "editMessageText");
  assert.equal(reply?.message_id, 77);
  assert.equal(reply?.parse_mode, "HTML");
  assert.match(String(reply?.text), /Иван — Лёд &lt;на&gt; шее/u);
  assert.match(String(reply?.text), /<code>1234567890123<\/code>/u);
  assert.match(String(reply?.text), /Ещё 3 черновика/u);
});

test("balance and smart links in the chat", async () => {
  const balance = await handleAppBotUpdate(callback("balance"), deps(true));
  assert.match(String(balance?.text), /Доступно к выводу: <b>1[\s\u00a0]?250,5/u);
  assert.match(String(balance?.text), /Ждут вашего подтверждения/u);
  assert.doesNotMatch(String(balance?.text), /комисси|%/iu);
  const links = await handleAppBotUpdate(callback("links"), deps(true));
  assert.match(String(links?.text), /https:\/\/icecreammusic\.net\/l\/abc123/u);
  assert.match(String(links?.text), /<a href="https:\/\/icecreammusic\.net\/l\/%D0%BE%D0%BB%D0%B5%D0%B3-jijo">https:\/\/icecreammusic\.net\/l\/олег-jijo<\/a>/u);
});

test("screens without a linked cabinet point to the Mini App", async () => {
  const reply = await handleAppBotUpdate(
    { message: { chat: { id: 5, type: "private" }, from: { id: 5 }, text: "/balance@icm_bot" } },
    deps(false)
  );
  assert.match(String(reply?.text), /не подключён/u);
});

test("empty lists", () => {
  assert.match(formatReleaseStatusList([]), /Релизов пока нет/u);
  assert.match(formatReleaseStatusList([], 1), /Ещё 1 черновик —/u);
  assert.match(formatSmartLinks([]), /появится, когда релиз примут/u);
});

test("/start comes as the banner photo; buttons under it change the caption", async () => {
  const withBanner = { ...deps(true), welcomePhotoUrl: "https://www.icecreammusic.net/brand/tg-welcome.jpg" };
  const start = await handleAppBotUpdate({ message: { chat: { id: 5, type: "private" }, from: { id: 5 }, text: "/start" } }, withBanner);
  assert.equal(start?.method, "sendPhoto");
  assert.equal(start?.photo, "https://www.icecreammusic.net/brand/tg-welcome.jpg");
  assert.match(String(start?.caption), /С возвращением/u);

  const onPhoto = {
    callback_query: {
      id: "q",
      from: { id: 5 },
      message: { message_id: 9, chat: { id: 5, type: "private" }, photo: [{}] },
      data: "balance"
    }
  };
  const balance = await handleAppBotUpdate(onPhoto, withBanner);
  assert.equal(balance?.method, "editMessageCaption");
  assert.match(String(balance?.caption), /Баланс/u);
});

test("celebration links: release id goes into a safe path", async () => {
  const { celebrateDestination } = await import("@/lib/telegram-mini-app-destinations");
  const id = "0b8f2a0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
  assert.equal(celebrateDestination(id).length <= 64, true);
  assert.equal(resolveMiniAppDestination(celebrateDestination(id)), `/dashboard/celebrate/${id}`);
  assert.equal(resolveMiniAppDestination("celebrate-../../admin"), "/dashboard/releases");
});

test("release approved caption escapes the title", async () => {
  const { buildReleaseApprovedCaption } = await import("@/lib/telegram-app-bot-notify");
  const caption = buildReleaseApprovedCaption("Лёд <на> шее", "Иван");
  assert.match(caption, /Релиз принят!/u);
  assert.match(caption, /Иван — Лёд &lt;на&gt; шее/u);
});

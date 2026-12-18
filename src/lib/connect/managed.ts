import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { digest, nonce } from "./links";
import { setBotTexts } from "./bot-profile";
import { call, channelEnabled, hookUrl, identity, ProviderError, seal } from "./providers";

/**
 * «Создать бота студии» through Telegram Managed Bots (Bot API 9.6). The platform's manager bot,
 * with Bot Management Mode switched on in @BotFather, asks Telegram to create a bot for the
 * partner; the partner only confirms the name and address in Telegram and never sees a token.
 *
 * 1. The cabinet issues a one-time link to the manager bot: t.me/{manager}?start=mb_…
 * 2. /start mb_… pairs the Telegram account with the partner and shows the
 *    `request_managed_bot` keyboard button with a suggested name and address.
 * 3. Telegram sends the manager a `managed_bot` update; the server takes the token with
 *    getManagedBotToken, keeps it sealed and sets the bot's webhook, as for a bot added by hand.
 * 4. The partner opens the new bot once: that /start is the incoming test the channel needs
 *    before it is shown as connected.
 */

const TTL_MINUTES = 30;
const START = /^\/start mb_([\w-]{32})$/u;

type Manager = { username: string; token: string; secret: string };

function manager(): Manager | null {
  const username = process.env.PARTNER_CONNECT_MANAGER_BOT?.replace(/^@/u, "") ?? "";
  const token = process.env.PARTNER_CONNECT_MANAGER_TOKEN ?? "";
  const secret = process.env.PARTNER_CONNECT_MANAGER_SECRET ?? "";
  if (!/^\w{5,32}bot$/iu.test(username) || !token || !/^[\w-]{24,256}$/u.test(secret)) return null;
  return { username, token, secret };
}

export function managedBotsEnabled() {
  return channelEnabled("telegram") && manager() !== null;
}

// The manager bot is asked who it is at most every 10 minutes: a wrong token or name hides «Создать бота»
// instead of sending partners to a bot Telegram does not know.
let checked: { at: number; key: string; ok: boolean } | null = null;
export async function managedBotsReady(): Promise<boolean> {
  const bot = manager();
  if (!bot || !channelEnabled("telegram")) return false;
  const key = bot.username + ":" + digest(bot.token);
  if (checked && checked.key === key && Date.now() - checked.at < 10 * 60_000) return checked.ok;
  let ok = false;
  try {
    const me = await call("telegram", bot.token, "getMe");
    ok = String(me?.username ?? "").toLowerCase() === bot.username.toLowerCase();
  } catch { ok = false; }
  checked = { at: Date.now(), key, ok };
  return ok;
}

export function managerSecret() {
  return manager()?.secret ?? null;
}

/** A bot address Telegram may accept: latin letters, digits and _, 5–32 characters, ending in "bot". */
export function suggestedUsername(slug: string) {
  const base = slug.toLowerCase().replace(/[^a-z0-9]+/gu, "_").replace(/^[\d_]+|_+$/gu, "").slice(0, 24).replace(/_+$/u, "") || "studio";
  return (base.length < 2 ? base + "_studio" : base) + "_bot";
}

export async function startBotCreation(partnerId: string): Promise<string> {
  const bot = manager();
  if (!bot || !channelEnabled("telegram")) throw new ProviderError("Создание бота пока недоступно.");
  const [active] = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM icecream.connect_channels WHERE partner_id=${partnerId}::uuid AND channel='telegram' AND status<>'disconnected'`;
  if (active) throw new ProviderError("Сначала отключите текущего Telegram-бота.");
  const code = nonce().slice(0, 32);
  await prisma.$executeRaw`DELETE FROM icecream.connect_bot_requests WHERE expires_at < now() - interval '1 day'`;
  await prisma.$executeRaw`INSERT INTO icecream.connect_bot_requests(partner_id,hash,expires_at)
    VALUES(${partnerId}::uuid,${digest(code)},now() + make_interval(mins => ${TTL_MINUTES}::int))`;
  return `https://t.me/${bot.username}?start=mb_${code}`;
}

const user = z.object({ id: z.number().int().positive(), is_bot: z.boolean() });
const update = z.object({
  message: z.object({
    chat: z.object({ id: z.number().int(), type: z.string() }),
    from: user.optional(),
    text: z.string().max(4096).optional()
  }).optional(),
  managed_bot: z.object({
    user,
    bot: z.object({ id: z.number().int().positive(), username: z.string().max(64).optional(), is_bot: z.literal(true) })
  }).optional()
});

async function say(bot: Manager, chatId: number, text: string, markup?: unknown) {
  await call("telegram", bot.token, "sendMessage", {
    chat_id: String(chatId), text, link_preview_options: '{"is_disabled":true}',
    ...(markup ? { reply_markup: JSON.stringify(markup) } : {})
  }).catch(() => null);
}

/** Puts a bot made for the partner into the same «verifying» state as a bot connected by token. */
async function attach(partnerId: string, token: string, actor: string) {
  const account = await identity("telegram", token);
  const id = randomUUID();
  const secret = randomBytes(32).toString("hex");
  const check = "v_" + randomBytes(16).toString("hex");
  await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT id FROM icecream.partner_accounts WHERE id=${partnerId}::uuid FOR UPDATE`;
    await db.$executeRaw`
      INSERT INTO icecream.connect_channels(id,partner_id,channel,status,external_id,username,credentials,challenge)
      VALUES(${id}::uuid,${partnerId}::uuid,'telegram','verifying',${account.externalId},${account.username},
        ${seal(id, { token, secret })},${"/start " + check})`;
    await db.$executeRaw`INSERT INTO icecream.connect_channel_audit(channel_id,actor,action) VALUES(${id}::uuid,${actor},'create_bot')`;
  });
  try {
    if (await call("telegram", token, "setWebhook", {
      url: hookUrl(id, "telegram"), secret_token: secret, allowed_updates: '["message","edited_message","callback_query"]'
    }) !== true) throw new ProviderError();
  } catch (error) {
    await prisma.$executeRaw`UPDATE icecream.connect_channels SET status='error',updated_at=now() WHERE id=${id}::uuid`;
    throw error;
  }
  // A new bot has empty profile texts; the avatar follows from the cabinet (it needs a JPEG made in the browser).
  const [brand] = await prisma.$queryRaw<{ brand_name: string }[]>`
    SELECT brand_name FROM icecream.partner_accounts WHERE id=${partnerId}::uuid`;
  await setBotTexts(token, brand?.brand_name ?? "").catch(() => null);
  return { id, username: account.username, check };
}

export async function managerUpdate(data: unknown): Promise<void> {
  const bot = manager();
  const parsed = update.safeParse(data);
  if (!bot || !parsed.success) return;
  const { message, managed_bot: created } = parsed.data;

  if (message?.from && !message.from.is_bot && message.chat.type === "private" && message.text) {
    const pairing = START.exec(message.text.trim());
    if (!pairing) {
      if (message.text.startsWith("/start")) {
        await say(bot, message.chat.id, "Этот бот создаёт Telegram-ботов для студий ICECREAMMUSIC. Откройте партнёрский кабинет → Настройки → Связь с клиентами и нажмите «Создать бота студии».");
      }
      return;
    }
    const [row] = await prisma.$queryRaw<{ brand_name: string; slug: string }[]>`
      UPDATE icecream.connect_bot_requests r SET telegram_user_id=${message.from.id}
      FROM icecream.partner_accounts p
      WHERE r.hash=${digest(pairing[1])} AND r.used_at IS NULL AND r.expires_at>now() AND r.telegram_user_id IS NULL
        AND p.id=r.partner_id AND p.status='active'
      RETURNING p.brand_name, p.slug`;
    if (!row) {
      await say(bot, message.chat.id, "Ссылка устарела или уже использована. Нажмите «Создать бота студии» в кабинете ещё раз.");
      return;
    }
    // An older Telegram app shows a message with the new «create bot» button as an empty bubble, text included.
    // The explanation goes first on its own, so it is readable on any version.
    await say(bot, message.chat.id,
      `Создадим бота для «${row.brand_name}». Нажмите кнопку «Создать бота студии» ниже: Telegram предложит название и адрес, их можно изменить. Токен останется у ICECREAMMUSIC в зашифрованном виде, вам не нужно его копировать.\n\nЕсли кнопки нет или ниже пустое сообщение, обновите Telegram до последней версии или откройте этот чат на телефоне.`);
    await say(bot, message.chat.id, "👇 Создать бота студии",
      {
        keyboard: [[{
          text: "Создать бота студии",
          request_managed_bot: {
            request_id: Math.floor(Math.random() * 2_000_000_000) + 1,
            suggested_name: row.brand_name.slice(0, 64),
            suggested_username: suggestedUsername(row.slug)
          }
        }]],
        resize_keyboard: true, one_time_keyboard: true
      });
    return;
  }

  if (!created || created.user.is_bot) return;
  const [request] = await prisma.$queryRaw<{ id: string; partner_id: string }[]>`
    UPDATE icecream.connect_bot_requests SET used_at=now()
    WHERE id=(SELECT id FROM icecream.connect_bot_requests
      WHERE telegram_user_id=${created.user.id} AND used_at IS NULL AND expires_at>now()
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id, partner_id`;
  // A bot made with the manager but not started from a cabinet link is left alone.
  if (!request) return;
  try {
    const token = await call("telegram", bot.token, "getManagedBotToken", { user_id: String(created.bot.id) });
    if (typeof token !== "string") throw new ProviderError();
    const channel = await attach(request.partner_id, token, "telegram:" + created.user.id);
    await prisma.$executeRaw`UPDATE icecream.connect_bot_requests SET channel_id=${channel.id}::uuid WHERE id=${request.id}::uuid`;
    await say(bot, created.user.id,
      `Бот @${channel.username} создан и подключён к ICECREAMMUSIC. Последний шаг: откройте его и нажмите «Запустить», чтобы проверить связь.`,
      { inline_keyboard: [[{ text: `Открыть @${channel.username}`, url: `https://t.me/${channel.username}?start=${channel.check}` }]] });
  } catch {
    await say(bot, created.user.id, "Не удалось подключить созданного бота. Откройте кабинет и попробуйте снова или подключите бота по токену.", { remove_keyboard: true });
  }
}

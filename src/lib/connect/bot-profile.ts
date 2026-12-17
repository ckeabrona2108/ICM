import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { call, type Connection, ProviderError, unseal } from "./providers";

/** Telegram's limits: description up to 512 characters, short description (bot profile) up to 120. */
export function botTexts(brandName: string) {
  const name = brandName.trim().slice(0, 80) || "студии";
  return {
    description: `Бот ${name}. Напишите, что нужно сделать с треком: сведение, мастеринг, бит или запись. `
      + "Можно прислать демо или ссылку на облако. Регистрироваться не нужно, ответим здесь же.",
    short: `Заказы и вопросы ${name}. Ответим прямо в этом чате.`.slice(0, 120)
  };
}

const keyFor = (channelId: string) => `connect_bot_profile:${channelId}`;

/** When the bot last got its avatar, so the cabinet sets it once on its own and then only on request. */
export async function readBotProfiles(channelIds: string[]) {
  if (!channelIds.length) return new Map<string, string>();
  const rows = await prisma.platform_settings.findMany({
    where: { key: { in: channelIds.map(keyFor) } }, select: { key: true, value_json: true }
  });
  return new Map(rows.map((row) => [
    row.key.slice(keyFor("").length),
    String((row.value_json as { photoAt?: string } | null)?.photoAt ?? "")
  ]));
}

async function remember(channelId: string, userId: string | null) {
  const data = { value_json: { photoAt: new Date().toISOString() }, updated_by_id: userId };
  await prisma.platform_settings.upsert({
    where: { key: keyFor(channelId) }, create: { id: randomUUID(), key: keyFor(channelId), ...data }, update: data
  });
}

/** Name-independent texts of the bot's profile: what a client sees before pressing «Запустить». */
export async function setBotTexts(token: string, brandName: string) {
  const { description, short } = botTexts(brandName);
  await call("telegram", token, "setMyDescription", { description });
  await call("telegram", token, "setMyShortDescription", { short_description: short });
}

const JPEG = [0xff, 0xd8, 0xff];
export const maxAvatarBytes = 2 * 1024 * 1024;

/**
 * Sets the bot's avatar and texts with the bot's own token (Bot API 9.4 setMyProfilePhoto).
 * The picture comes as a JPEG made in the partner's browser: Telegram accepts only .JPG here,
 * and the server has no image library to convert PNG or WebP logos.
 */
export async function brandBot(row: Connection, brandName: string, jpeg: Buffer, userId: string) {
  if (row.channel !== "telegram") throw new ProviderError("Аватар можно поставить только Telegram-боту.");
  if (jpeg.length < 100 || jpeg.length > maxAvatarBytes || !JPEG.every((byte, i) => jpeg[i] === byte)) {
    throw new ProviderError("Нужна картинка JPG до 2 МБ.");
  }
  const { token } = unseal(row);
  const boundary = randomUUID();
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="photo"\r\n\r\n`
    + JSON.stringify({ type: "static", photo: "attach://avatar" })
    + `\r\n--${boundary}\r\nContent-Disposition: form-data; name="avatar"; filename="avatar.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  async function* body() { yield head; yield jpeg; yield tail; }
  if (await call("telegram", token, "setMyProfilePhoto", {}, {
    data: body(), type: "multipart/form-data; boundary=" + boundary, length: head.length + jpeg.length + tail.length
  }) !== true) throw new ProviderError();
  await setBotTexts(token, brandName);
  await remember(row.id, userId);
}

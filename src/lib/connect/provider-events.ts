import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Incoming } from "./types";

export const downloadLimit = 20 * 1024 * 1024;
export const documentLimit = 50 * 1024 * 1024;
/** What each bot can pass on in one file: Telegram bots stop at 50 MB, VK documents at 200 MB. */
export const documentLimits = { telegram: documentLimit, vk: 200 * 1024 * 1024 } as const;
export const cloudWarning = "Размер файла превышает допустимый лимит Partner Connect. Загрузите его на Яндекс Диск, Google Drive, Dropbox или другое облачное хранилище и отправьте ссылку в этот чат";

export function matchesSecret(actual: unknown, expected: string) {
  if (typeof actual !== "string" || !expected) return false;
  const bytes = Buffer.from(expected);
  return Buffer.byteLength(actual) === bytes.length && timingSafeEqual(Buffer.from(actual), bytes);
}

export async function boundedJson(request: Request, limit: number) {
  if (!request.body || Number(request.headers.get("content-length")) > limit) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { void reader.cancel().catch(() => null); return null; }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString()) as unknown;
  } catch { return null; }
}

const id = z.number().int().positive().safe();
const body = z.string().max(4096);
const file = z.object({
  file_id: z.string().min(1).max(1024), file_name: z.string().optional(),
  mime_type: z.string().optional(), file_size: id.optional()
});
const actor = z.object({ id, is_bot: z.literal(false), first_name: z.string(), last_name: z.string().optional() });
const message = z.object({
  message_id: id, chat: z.object({ type: z.literal("private"), id }),
  from: actor.optional(), text: body.optional(), caption: body.optional(),
  document: file.optional(), audio: file.optional(), voice: file.optional(),
  video: file.optional(), photo: z.array(file).optional()
});
const telegram = z.object({
  update_id: z.number().int().nonnegative().safe(),
  message: message.optional(), edited_message: message.optional(),
  callback_query: z.object({ id: z.string(), from: actor, data: z.string().max(64), message: message.omit({from:true}) }).optional()
});
export function telegramEvent(channelId: string, value: unknown): Incoming | null {
  const update = telegram.safeParse(value).data;
  const callback = update?.callback_query;
  const msg = update?.message ?? update?.edited_message;
  const from = callback?.from ?? msg?.from;
  const chat = callback?.message.chat ?? msg?.chat;
  if (!update || !from || from.id !== chat?.id) return null;
  const item = msg?.document ?? msg?.audio ?? msg?.voice ?? msg?.video ?? msg?.photo?.at(-1);
  const text = callback?.data ?? msg?.text ?? msg?.caption ?? "";
  if (!text.trim() && !item) return null;
  return {
    channelId, eventId: String(update.update_id), sender: String(from.id), peer: String(from.id),
    name: [from.first_name,from.last_name].filter(Boolean).join(" ").slice(0,120), text,
    messageId: callback ? "callback-" + callback.id : String(msg?.message_id),
    edited: Boolean(update.edited_message),
    attachment: item && {
      fileId: item.file_id, name: (item.file_name || (msg?.photo ? "photo.jpg" : "file")).slice(0,200),
      mime: (item.mime_type || (msg?.photo ? "image/jpeg" : "application/octet-stream")).slice(0,120),
      size: item.file_size ?? 0
    }
  };
}

export const vkEnvelope = z.object({group_id:id, secret:z.string(), type:z.string()});
const vkUpdate = z.object({
  type:z.enum(["message_new","message_edit"]), event_id:z.string().min(1).max(128),
  object:z.object({ message:z.object({
    id:z.number().int().nonnegative(), conversation_message_id:id.optional(), peer_id:id, from_id:id,
    text:body, out:z.literal(0).optional(), payload:z.string().max(1024).optional(),
    attachments:z.array(z.unknown()).optional()
  }) })
});
export function vkEvent(channelId:string,value:unknown):Incoming|null {
  const update = vkUpdate.safeParse(value).data;
  const msg = update?.object.message;
  if (!msg || !update || msg.peer_id !== msg.from_id || !(msg.conversation_message_id || msg.id)) return null;
  const peer = String(msg.peer_id);
  let text = msg.text;
  if (msg.payload && update.type === "message_new") {
    try {
      const payload = JSON.parse(msg.payload);
      if (typeof payload?.action === "string" && payload.action.length <= 64) text = payload.action;
    } catch { /* use visible message */ }
  }
  if (msg.attachments?.length) text += "\n[Вложение VK доступно в сообществе]";
  if (!text.trim()) return null;
  return { channelId, eventId:update.event_id, peer, sender:peer, name:"VK " + peer,
    text, messageId:String(msg.conversation_message_id || msg.id), edited:update.type === "message_edit" };
}

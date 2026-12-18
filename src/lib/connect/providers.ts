import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { request } from "node:https";
import type { IncomingMessage } from "node:http";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { prisma } from "@/lib/prisma";
import { vkRandomIdFor } from "@/lib/vk-messages";
import type { Button, Channel } from "./types";
import { cloudWarning, documentLimits, downloadLimit } from "./provider-events";

type Credentials = { token:string; secret:string; confirmationCode?:string };
export type Connection = {
  id:string; channel:Channel; status:string; external_id:string; credentials:string; challenge:string|null;
};
export class ProviderError extends Error {
  constructor(message = "Ошибка связи с каналом.", readonly reauth = false, readonly retryAfter?:number) {
    super(message);
  }
}

function key() {
  const bytes = Buffer.from(process.env.PARTNER_CONNECT_KEY ?? "", "base64");
  if (bytes.length !== 32) throw new ProviderError("Не настроено шифрование.");
  return bytes;
}
/**
 * Where Telegram and VK deliver a channel's events. Telegram cannot reach the production server,
 * so for Telegram PARTNER_CONNECT_TELEGRAM_HOOK_BASE can name the relay's /connect-hook path, which
 * forwards the update unchanged to /api/connect/hook/{id} (the secret header is checked here).
 */
export function hookUrl(id:string, channel:Channel = "vk") {
  const origin = new URL(process.env.PARTNER_CONNECT_ORIGIN ?? "");
  if (origin.protocol !== "https:") throw new ProviderError();
  const relay = channel === "telegram" ? process.env.PARTNER_CONNECT_TELEGRAM_HOOK_BASE?.replace(/\/+$/,"") : "";
  if (relay) {
    if (!relay.startsWith("https://")) throw new ProviderError();
    return relay + "/" + id;
  }
  return origin.origin + "/api/connect/hook/" + id;
}

/** api.telegram.org is blocked from the production server: calls go through the same relay as the platform bots. */
function telegramBase() {
  const relay = process.env.TELEGRAM_API_BASE?.replace(/\/+$/,"");
  return relay ? { base:relay + "/connect", secret:process.env.TELEGRAM_RELAY_SECRET || "" } : { base:"https://api.telegram.org", secret:"" };
}
export function channelEnabled(channel:string) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return false;
  try { key(); hookUrl(""); } catch { return false; }
  return channel === "telegram" ? process.env.PARTNER_CONNECT_TELEGRAM_ENABLED === "true"
    : channel === "vk" && process.env.PARTNER_CONNECT_VK_ENABLED === "true";
}
export function seal(id:string, credentials:Credentials) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm",key(),iv);
  cipher.setAAD(Buffer.from(id));
  const data = Buffer.concat([cipher.update(JSON.stringify(credentials)),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]).toString("base64");
}
export function unseal(row:Connection):Credentials {
  const data = Buffer.from(row.credentials,"base64");
  const cipher = createDecipheriv("aes-256-gcm",key(),data.subarray(0,12));
  cipher.setAAD(Buffer.from(row.id));
  cipher.setAuthTag(data.subarray(12,28));
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString());
}

export async function activeConnection(id:string) {
  const [row] = await prisma.$queryRaw<Connection[]>`
    SELECT c.* FROM icecream.connect_channels c JOIN icecream.partner_accounts p ON p.id=c.partner_id
    WHERE c.id=${id}::uuid AND c.status IN ('connected','verifying') AND p.status='active'`;
  if (!row || !channelEnabled(row.channel)) return null;
  return row;
}

// Keep bot-token URLs out of framework request instrumentation and caches.
async function transport(url:string, body?:string|AsyncIterable<Uint8Array>, type?:string, length?:number) {
  const {base,secret} = telegramBase();
  const relayed = Boolean(secret) && url.startsWith(base + "/");
  return new Promise<IncomingMessage>((resolve,reject)=>{
    const req = request(url,{
      // A file of up to 200 MB is streamed through: give it time on a slow line.
      // An empty form (getMe) is still a POST: the relay passes only POST to Telegram.
      method:body !== undefined ? "POST":"GET", signal:AbortSignal.timeout(typeof body === "string" ? 10000 : 900000),
      headers:{
        ...(body !== undefined ? {"Content-Type":type!, "Content-Length":length ?? Buffer.byteLength(body as string)} : {}),
        ...(relayed ? {"X-Relay-Secret":secret} : {})
      }
    },resolve);
    req.once("error",(error)=>{ console.error("[connect] request failed: " + error.message); reject(new ProviderError()); });
    if (typeof body === "string" || !body) req.end(body);
    else void pipeline(body,req).catch(()=>reject(new ProviderError()));
  });
}

export async function call(channel:Channel,token:string,method:string,args:Record<string,string>={},
  upload?:{data:AsyncIterable<Uint8Array>;type:string;length:number}) {
  const tg = channel === "telegram";
  const url = tg ? telegramBase().base + "/bot" + token + "/" + method : "https://api.vk.ru/method/" + method;
  const form = new URLSearchParams(tg ? args : {...args,access_token:token,v:"5.199"});
  try {
    const response = await transport(url,upload?.data ?? form.toString(),upload?.type ?? "application/x-www-form-urlencoded",upload?.length);
    let json = "";
    response.setEncoding("utf8");
    for await (const chunk of response) {
      json += chunk;
      if (json.length > 256000) throw new ProviderError();
    }
    let result: ReturnType<typeof JSON.parse>;
    try { result = JSON.parse(json); }
    catch {
      // A relay or proxy page instead of the provider's answer: log the status, never the token.
      console.error("[connect] " + channel + " " + method + ": not JSON, HTTP " + response.statusCode + ": " + json.slice(0, 80));
      throw new ProviderError();
    }
    if (response.statusCode === 200 && (tg ? result.ok === true : result.response != null)) {
      return tg ? result.result : result.response;
    }
    const code = tg ? result.error_code : result.error?.error_code;
    if (tg ? [401,404].includes(code) : [5,27,28].includes(code)) throw new ProviderError("Проверьте токен канала.",true);
    if (tg ? code === 403 : [901,902].includes(code)) throw new ProviderError("Клиент запретил сообщения.");
    if (tg ? code === 429 : code === 6) throw new ProviderError("Лимит запросов.",false,Math.max(1,Number(result.parameters?.retry_after)||2));
    throw new ProviderError("Провайдер отклонил запрос.");
  } catch (e) {
    if (!(e instanceof ProviderError)) console.error("[connect] " + channel + " " + method + ": " + (e instanceof Error ? e.message : String(e)));
    throw e instanceof ProviderError ? e : new ProviderError();
  }
}

export async function identity(channel:Channel, token:string, groupId?:string) {
  if (channel === "telegram") {
    if (!/^\d{4,20}:[A-Za-z0-9_-]{20,128}$/.test(token)) throw new ProviderError("Проверьте токен Telegram.");
    const bot = await call(channel,token,"getMe");
    if (!bot?.is_bot || !bot.username || !bot.id) throw new ProviderError();
    return { externalId:String(bot.id), username:String(bot.username) };
  }
  const permissions = await call(channel,token,"groups.getTokenPermissions");
  if (!permissions?.permissions?.some((p:{name:string;setting:number})=>p.name==="messages" && p.setting>0))
    throw new ProviderError("Нужен ключ сообщества с правом «Сообщения».");
  // Without a group_id the API resolves the community that issued the token.
  const info = await call(channel,token,"groups.getById");
  const group = info?.groups?.[0] ?? info?.[0];
  // The community is taken from the key itself; an ID, when given, must match it.
  if (!group?.id || (groupId && String(group.id)!==groupId)) throw new ProviderError("ID сообщества не совпадает с ключом.");
  return {externalId:String(group.id),username:String(group.screen_name || group.name)};
}

async function authorized<T>(row:Connection, send:(token:string)=>Promise<T>) {
  try { return await send(unseal(row).token); }
  catch (e) {
    if (e instanceof ProviderError && e.reauth) {
      await prisma.$executeRaw`UPDATE icecream.connect_channels SET status='reauth',updated_at=now()
        WHERE id=${row.id}::uuid AND credentials=${row.credentials}`;
    }
    throw e instanceof ProviderError ? e : new ProviderError();
  }
}

const telegramMarkup = (buttons:Button[]) => JSON.stringify({inline_keyboard:buttons.map(b=>[
  {text:b.label,callback_data:b.data,url:b.url}
])});
const vkKeyboard = (buttons:Button[]) => JSON.stringify({inline:true,buttons:buttons.map(b=>[
  {action:b.url ? {type:"open_link",label:b.label,link:b.url} : {type:"text",label:b.label,payload:JSON.stringify({action:b.data})}}
])});

export async function sendText(row:Connection,peer:string,text:string,buttons:Button[]=[],messageId:string=randomUUID()):Promise<string> {
  return authorized(row,async token=>{
    if (row.channel==="telegram") {
      const result = await call("telegram",token,"sendMessage",{
        chat_id:peer,text,link_preview_options:'{"is_disabled":true}',
        ...(buttons.length ? {reply_markup:telegramMarkup(buttons)} : {})
      });
      if (!result?.message_id) throw new ProviderError();
      return String(result.message_id);
    }
    const result = await call("vk",token,"messages.send",{
      peer_id:peer,message:text,random_id:String(vkRandomIdFor(messageId)||1),dont_parse_links:"1",
      ...(buttons.length ? {keyboard:vkKeyboard(buttons)} : {})
    });
    if (!Number.isSafeInteger(result)) throw new ProviderError();
    return String(result);
  });
}

export async function sendExternal(channelId:string,peer:string,text:string,buttons?:Button[],messageId?:string) {
  const row = await activeConnection(channelId);
  if (row?.status!=="connected") throw new ProviderError("Канал отключён.");
  return sendText(row,peer,text,buttons,messageId);
}

let transfers = 0;
async function transfer<T>(fn:()=>Promise<T>) {
  if (transfers >= 4) throw new ProviderError("Одновременно передаётся слишком много файлов.");
  transfers++;
  try { return await fn(); } finally { transfers--; }
}

type DocumentNote = { caption?:string; buttons?:Button[]; messageId?:string };

/**
 * Hands one file to the client through the studio's bot. The bytes pass straight through to the
 * provider and are never kept by ICECREAMMUSIC. Telegram takes the file in one call; VK needs it
 * uploaded to its document server first, then sent as an attachment.
 */
export async function sendDocument(channelId:string,peer:string,stream:ReadableStream<Uint8Array>,name:string,size:number,note:DocumentNote={}) {
  // Nothing larger than any bot accepts is even looked up; the channel's own limit is checked next.
  if (!Number.isSafeInteger(size) || size<=0 || size>Math.max(...Object.values(documentLimits))) throw new ProviderError(cloudWarning);
  const row = await activeConnection(channelId);
  if (row?.status!=="connected") throw new ProviderError("Канал недоступен.");
  if (size>documentLimits[row.channel]) throw new ProviderError(cloudWarning);
  const boundary = randomUUID();
  const filename = name.slice(0,180).replace(/[\r\n"\\/]/g,"_");
  const field = (key:string,value:string) => `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`;
  const buttons = note.buttons ?? [];
  const caption = (note.caption ?? "").slice(0, row.channel==="telegram" ? 1024 : 4000);
  const fields = row.channel==="telegram"
    ? field("chat_id",peer) + (caption ? field("caption",caption) : "") + (buttons.length ? field("reply_markup",telegramMarkup(buttons)) : "")
    : "";
  const start = Buffer.from(fields + `--${boundary}\r\nContent-Disposition: form-data; name="${row.channel==="telegram" ? "document" : "file"}"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`);
  const end = Buffer.from("\r\n--"+boundary+"--\r\n");
  async function* multipart() {
    yield start;
    let bytes = 0;
    const reader = stream.getReader();
    try {
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > size) throw new ProviderError(cloudWarning);
        yield value;
      }
      if (bytes !== size) throw new ProviderError();
      yield end;
    } finally { await reader.cancel(); }
  }
  const upload = { data:multipart(), type:"multipart/form-data; boundary="+boundary, length:start.length + size + end.length };
  return transfer(()=>authorized(row,async token=>{
    if (row.channel==="telegram") {
      const result = await call("telegram",token,"sendDocument",{},upload);
      if (!result?.message_id) throw new ProviderError();
      return String(result.message_id);
    }
    const server = await call("vk",token,"docs.getMessagesUploadServer",{type:"doc",peer_id:peer});
    if (typeof server?.upload_url !== "string" || !server.upload_url.startsWith("https://")) throw new ProviderError();
    const response = await transport(server.upload_url,upload.data,upload.type,upload.length);
    let text = "";
    response.setEncoding("utf8");
    for await (const chunk of response) {
      text += chunk;
      if (text.length > 64000) throw new ProviderError();
    }
    const uploaded = JSON.parse(text || "{}") as { file?:string; error?:string };
    if (!uploaded.file) {
      // VK refuses some formats for documents, MP3 among them.
      throw new ProviderError(/ext|type|format/i.test(uploaded.error ?? "") ? "VK не принимает такой формат документа. Упакуйте файл в ZIP или пришлите WAV." : "VK не принял файл.");
    }
    const saved = await call("vk",token,"docs.save",{file:uploaded.file,title:filename});
    const doc = saved?.doc ?? saved?.[0];
    if (!doc?.id || !doc?.owner_id) throw new ProviderError();
    const sent = await call("vk",token,"messages.send",{
      peer_id:peer,message:caption,attachment:`doc${doc.owner_id}_${doc.id}`,
      random_id:String(vkRandomIdFor(note.messageId ?? randomUUID())||1),dont_parse_links:"1",
      ...(buttons.length ? {keyboard:vkKeyboard(buttons)} : {})
    });
    if (!Number.isSafeInteger(sent)) throw new ProviderError();
    return String(sent);
  }));
}

export async function openFile(channelId:string,fileId:string,size:number) {
  if (size>downloadLimit) throw new ProviderError(cloudWarning);
  const row = await activeConnection(channelId);
  if (row?.status!=="connected" || row.channel!=="telegram") throw new ProviderError("Канал недоступен.");
  if (transfers>=4) throw new ProviderError("Одновременно передаётся слишком много файлов.");
  transfers++;
  try {
    const response = await authorized(row,async token=>{
      const file = await call("telegram",token,"getFile",{file_id:fileId});
      if (file?.file_size > downloadLimit) throw new ProviderError(cloudWarning);
      if (!file?.file_path || !/^[\w./-]+$/.test(file.file_path) || file.file_path.includes("..")) throw new ProviderError();
      return transport(telegramBase().base+"/file/bot"+token+"/"+file.file_path);
    });
    if (response.statusCode!==200 || Number(response.headers["content-length"])>downloadLimit) {
      response.destroy();
      throw new ProviderError("Файл недоступен.");
    }
    let bytes = 0;
    const bounded = (Readable.toWeb(response) as ReadableStream<Uint8Array>).pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
      transform(chunk,controller) {
        bytes += chunk.byteLength;
        if (bytes > downloadLimit) throw new ProviderError(cloudWarning);
        controller.enqueue(chunk);
      }
    }));
    response.once("close",()=>{transfers--;});
    return bounded;
  } catch (e) {
    transfers--;
    throw e;
  }
}

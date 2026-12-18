import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { requirePartner } from "@/lib/partner-studio-auth";
import { partnerConnectSettingsSchema } from "@/lib/partner-connect-settings";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { boundedJson } from "@/lib/connect/provider-events";
import { readBotProfiles } from "@/lib/connect/bot-profile";
import { readShowcaseCabinet } from "@/lib/partner-showcase";
import type { PartnerAccount } from "@/lib/partner-account";

/** The logo for the bot avatar: the account logo (set by the admin) or the one on the showcase. */
async function logoOf(partner:PartnerAccount) {
  if (partner.logoUrl) return partner.logoUrl;
  return (await readShowcaseCabinet(partner.id).catch(()=>null))?.draft?.logoUrl || null;
}
import { managedBotsReady, startBotCreation } from "@/lib/connect/managed";
import { call, channelEnabled, type Connection, hookUrl, identity, ProviderError, seal, unseal } from "@/lib/connect/providers";

const providers = ["telegram","vk"] as const;
const schema = z.object({
  provider:z.enum(providers), action:z.enum(["connect","settings","disconnect","create_bot"]),
  token:z.string().trim().min(20).max(1024).optional(), groupId:z.string().regex(/^[1-9]\d{0,14}$/).optional(),
  secret:z.string().regex(/^[a-zA-Z0-9]{24,64}$/).optional(), confirmationCode:z.string().trim().regex(/^[\w-]{4,128}$/).optional(),
  overwrite:z.boolean().optional(), settings:partnerConnectSettingsSchema.optional()
});
const fail = (error:string,status=400)=>Response.json({error},{status});

async function list(partnerId:string, logoUrl:string|null) {
  type View = Omit<Connection,"credentials"> & { username:string;settings:unknown;managed:boolean };
  const rows = providers.some(channelEnabled) ? await prisma.$queryRaw<View[]>`
    SELECT DISTINCT ON (channel) id,channel,status,external_id,username,settings,challenge,
      EXISTS(SELECT 1 FROM icecream.connect_channel_audit a WHERE a.channel_id=c.id AND a.action='create_bot') AS managed
    FROM icecream.connect_channels c WHERE partner_id=${partnerId}::uuid
    ORDER BY channel,(status='disconnected'),updated_at DESC` : [];
  const avatars = await readBotProfiles(rows.filter(r=>r.channel==="telegram").map(r=>r.id)).catch(()=>new Map<string,string>());
  const managerReady = await managedBotsReady();
  const channels = providers.map(provider=>{
    if (!channelEnabled(provider)) return {provider,status:"development"};
    const row = rows.find(r=>r.channel===provider);
    const canCreateBot = provider==="telegram" && managerReady;
    if (!row) return {provider,status:"not_connected",canCreateBot};
    return { provider,id:row.id,status:row.status,externalId:row.external_id,username:row.username,
      settings:partnerConnectSettingsSchema.parse(row.settings),canCreateBot,
      ...(provider==="telegram" && {managed:row.managed,avatarAt:avatars.get(row.id) || null,logoUrl}),
      ...(row.status==="verifying" && {webhookUrl:hookUrl(row.id,row.channel),testCommand:row.challenge}) };
  });
  return Response.json({channels},{headers:{"Cache-Control":"private, no-store"}});
}

export async function GET() {
  const auth = await requirePartner();
  if ("error" in auth) return auth.error;
  return list(auth.partner.id,await logoOf(auth.partner));
}

export async function POST(request:Request) {
  const auth = await requirePartner();
  if ("error" in auth) return auth.error;
  const partner = auth.partner.id;
  const limited = enforceRateLimit({key:"connect-config:"+partner,limit:20,windowMs:60000});
  if (limited) return limited;
  if (request.headers.get("content-type")?.split(";")[0]!=="application/json") return fail("Ожидается JSON.",415);
  const input = schema.safeParse(await boundedJson(request,96*1024)).data;
  if (!input) return fail("Проверьте параметры канала.");
  const {provider,action,settings,secret,confirmationCode,token,groupId} = input;
  if (action!=="disconnect" && !channelEnabled(provider)) return fail("Канал недоступен.",403);
  try {
    if (action==="create_bot") {
      if (provider!=="telegram" || !await managedBotsReady()) return fail("Создание бота пока недоступно.",403);
      return Response.json({url:await startBotCreation(partner)},{headers:{"Cache-Control":"private, no-store"}});
    }
    const account = action==="connect" && token ? await identity(provider,token,groupId) : null;
    if (action==="connect" && (!account || (provider==="vk" && (!secret || !confirmationCode)))) return fail("Заполните данные подключения.");
    const webhook = account && provider==="telegram" ? await call(provider,token!,"getWebhookInfo") : null;
    const result = await prisma.$transaction(async db=>{
      await db.$queryRaw`SELECT id FROM icecream.partner_accounts WHERE id=${partner}::uuid FOR UPDATE`;
      const [current] = await db.$queryRaw<Connection[]>`
        SELECT * FROM icecream.connect_channels WHERE partner_id=${partner}::uuid AND channel=${provider} AND status<>'disconnected' FOR UPDATE`;
      let id = current?.id;
      if (account && token) {
        if (current && current.external_id!==account.externalId) return fail("Сначала отключите прежний канал.",409);
        const [existing] = await db.$queryRaw<{id:string;partner_id:string}[]>`
          SELECT id,partner_id FROM icecream.connect_channels WHERE channel=${provider} AND external_id=${account.externalId}`;
        if (existing && existing.partner_id!==partner) return fail("Канал уже закреплён за другим партнёром.",409);
        id = existing?.id ?? randomUUID();
        const url = hookUrl(id,provider);
        if (provider==="telegram" && typeof webhook?.url!=="string") throw new ProviderError();
        if (webhook?.url && webhook.url!==url && !input.overwrite)
          return Response.json({conflict:true,error:"Бот используется другим сервисом."},{status:409});
        const hookSecret = provider==="telegram" ? randomBytes(32).toString("hex") : secret!;
        const encrypted = seal(id,{token,secret:hookSecret,confirmationCode});
        // Telegram: the check is a deep link the partner just opens; VK has no start payload, so a typed command.
        const challenge = provider==="telegram" ? "/start v_"+randomBytes(16).toString("hex") : "/verify "+randomBytes(18).toString("hex");
        await db.$executeRaw`
          INSERT INTO icecream.connect_channels(id,partner_id,channel,status,external_id,username,credentials,challenge)
          VALUES(${id}::uuid,${partner}::uuid,${provider},'verifying',${account.externalId},${account.username},${encrypted},${challenge})
          ON CONFLICT(id) DO UPDATE SET status='verifying',username=excluded.username,credentials=excluded.credentials,
            challenge=excluded.challenge,updated_at=now()`;
        if (provider==="telegram" && await call(provider,token,"setWebhook",{
          url,secret_token:hookSecret,allowed_updates:'["message","edited_message","callback_query"]'
        })!==true) throw new ProviderError();
      } else if (!current) return fail("Канал отключён.",404);
      else if (action==="disconnect") {
        await db.$executeRaw`UPDATE icecream.connect_channels SET status='disconnected',credentials=NULL,challenge=NULL,
          updated_at=now() WHERE id=${id}::uuid`;
        await db.$executeRaw`UPDATE icecream.connect_messages SET state='failed',error_code='disconnected'
          WHERE state='queued' AND contact_id IN (SELECT id FROM icecream.connect_contacts WHERE channel_id=${id}::uuid)`;
        if (provider==="telegram") {
          try {
            const saved = unseal(current);
            if ((await call(provider,saved.token,"getWebhookInfo")).url===hookUrl(id,provider))
              await call(provider,saved.token,"deleteWebhook");
          } catch { /* Local revocation must succeed even if Telegram is unavailable. */ }
        }
      } else if (settings) {
        await db.$executeRaw`UPDATE icecream.connect_channels SET settings=${JSON.stringify(settings)}::jsonb,
          updated_at=now() WHERE id=${id}::uuid`;
      } else return fail("Проверьте настройки.");
      await db.$executeRaw`INSERT INTO icecream.connect_channel_audit(channel_id,actor,action)
        VALUES(${id}::uuid,${auth.userId},${action})`;
      return null;
    },{timeout:30000});
    return result ?? list(partner,await logoOf(auth.partner));
  } catch (e) {
    console.error("[connect] channel " + action + " failed:", e instanceof Error ? e.message : String(e));
    return fail(e instanceof ProviderError ? e.message : "Не удалось изменить канал. Повторите попытку.",502);
  }
}

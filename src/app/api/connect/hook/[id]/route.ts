import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { queueLegacySync } from "@/lib/legacy/sync";
import { enforceRateLimit, getRequestIp } from "@/lib/rate-limit";
import { receiveExternal } from "@/lib/connect/incoming";
import { activeConnection, call, sendText, unseal } from "@/lib/connect/providers";
import { boundedJson, matchesSecret, telegramEvent, vkEnvelope, vkEvent } from "@/lib/connect/provider-events";

export async function POST(request:Request,context:{params:Promise<{id:string}>}) {
  const {id} = await context.params;
  const reject = ()=>new Response(null,{status:403});
  const ok = ()=>new Response("ok");
  if (!z.string().uuid().safeParse(id).success) return reject();
  const limit = enforceRateLimit({key:"connect-hook:"+getRequestIp(request),limit:1200,windowMs:60000});
  if (limit) return limit;
  try {
    const row = await activeConnection(id);
    if (!row) return reject();
    const saved = unseal(row);
    const telegram = row.channel==="telegram";
    if (telegram && !matchesSecret(request.headers.get("x-telegram-bot-api-secret-token"),saved.secret)) return reject();
    const data = await boundedJson(request,256*1024);
    if (!data) return new Response(null,{status:400});
    if (!telegram) {
      const vk = vkEnvelope.safeParse(data).data;
      if (!vk || String(vk.group_id)!==row.external_id || !matchesSecret(vk.secret,saved.secret)) return reject();
      if (vk.type==="confirmation") return new Response(saved.confirmationCode);
    }
    const event = telegram ? telegramEvent(id,data) : vkEvent(id,data);
    if (!event) return ok();
    if (enforceRateLimit({key:"connect-peer:"+id+":"+event.peer,limit:45,windowMs:60000})) return ok();
    if (row.status==="verifying") {
      if (event.edited || !row.challenge || !matchesSecret(event.text,row.challenge)) return ok();
      const claimed = await prisma.$executeRaw`UPDATE icecream.connect_channels SET challenge=NULL
        WHERE id=${id}::uuid AND status='verifying' AND challenge=${row.challenge}`;
      if (!claimed) return ok();
      let status = "error";
      try {
        await sendText(row,event.peer,"ICECREAMMUSIC • Проверка подключения прошла успешно.");
        status = "connected";
      } finally {
        const verifiedPartner = await prisma.$transaction(async (db) => {
          const [partner] = await db.$queryRaw<{ id: string }[]>`
            SELECT p.id FROM icecream.partner_accounts p JOIN icecream.connect_channels h ON h.partner_id=p.id
            WHERE h.id=${id}::uuid AND p.status='active' FOR UPDATE OF p`;
          if (!partner) return null;
          const changed = await db.$executeRaw`UPDATE icecream.connect_channels SET status=${status},updated_at=now()
            WHERE id=${id}::uuid AND status='verifying' AND credentials=${row.credentials}`;
          if (!changed || status !== "connected") return null;
          await db.$executeRaw`INSERT INTO icecream.connect_channel_audit(channel_id,actor,action)
            VALUES(${id}::uuid,'provider','verified')`;
          await db.$executeRaw`INSERT INTO icecream.connect_events(partner_id,kind,entity_id)
            SELECT ${partner.id}::uuid,'verified_channel_pair',${id}::uuid
            WHERE 2=(SELECT COUNT(DISTINCT channel) FROM icecream.connect_channels
              WHERE partner_id=${partner.id}::uuid AND status='connected')
              AND NOT EXISTS (SELECT 1 FROM icecream.connect_events
                WHERE partner_id=${partner.id}::uuid AND kind='verified_channel_pair')`;
          return partner.id;
        });
        if (verifiedPartner) queueLegacySync(prisma, "PARTNER", verifiedPartner);
      }
      return ok();
    }
    if (event.text.startsWith("/verify ") || /^\/start v_[0-9a-f]{32}$/.test(event.text)) return ok();
    await receiveExternal(event);
    if (telegram && event.messageId.startsWith("callback-"))
      await call("telegram",saved.token,"answerCallbackQuery",{callback_query_id:event.messageId.slice(9)}).catch(()=>null);
    return ok();
  } catch { return new Response(null,{status:503}); }
}

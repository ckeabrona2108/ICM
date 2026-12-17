import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendPartnerNotification } from "@/lib/partner-notifications";
import { channelEnabled, sendExternal } from "./providers";
import type { Button } from "./types";

export type DB = Prisma.TransactionClient;
export const demoMode = (demo = false) => demo && process.env.E2E_DISPOSABLE_DATABASE === "1" && process.env.NODE_ENV !== "production";

export async function notify(contactId:string, id:string, message:string) {
  const [partner] = await prisma.$queryRaw<{user_id:string}[]>`
    SELECT p.user_id FROM icecream.connect_contacts c
    JOIN icecream.partner_accounts p ON p.id=c.partner_id AND p.status='active' WHERE c.id=${contactId}::uuid`;
  if (partner) await sendPartnerNotification({
    id, userId:partner.user_id, title:"Partner Connect", message,
    href:"/dashboard/partner/connect?contactId="+contactId, kind:"partner_project_update"
  });
}

export async function append(db:DB, contactId:string, orderId:string|null, body:string,
  kind:"out"|"status"|"note"="out", buttons?:Button[]) {
  const [message] = await db.$queryRaw<{id:string}[]>`
    INSERT INTO icecream.connect_messages(contact_id,order_id,kind,body,state,buttons)
    VALUES(${contactId}::uuid,${orderId}::uuid,${kind},${body},${kind==="out"?"queued":null},${buttons?.length?JSON.stringify(buttons):null}::jsonb)
    RETURNING id`;
  await db.$executeRaw`UPDATE icecream.connect_contacts SET updated_at=clock_timestamp() WHERE id=${contactId}::uuid`;
  return message.id;
}

export async function queueMessage(contactId:string,body:string,buttons?:Button[]) {
  await prisma.$transaction(db=>append(db,contactId,null,body,"out",buttons));
  await drain(contactId);
}

type Job = {id:string;channel_id:string;contact_id:string;channel:string;peer:string;body:string;buttons:Button[]|null;attempts:number};

// Only retry explicit rate limits. An interrupted HTTP response could already have delivered.
export async function drain(contactId:string|null = null, limit=6) {
  for (let i=0;i<limit;i++) {
    const [job] = await prisma.$queryRaw<Job[]>`
      WITH candidate AS (
        SELECT m.id,c.peer,c.channel_id,h.channel FROM icecream.connect_messages m
        JOIN icecream.connect_contacts c ON c.id=m.contact_id
        JOIN icecream.connect_channels h ON h.id=c.channel_id AND h.status='connected'
        JOIN icecream.partner_accounts p ON p.id=c.partner_id AND p.status='active'
        WHERE m.kind='out' AND m.state='queued' AND m.next_at<=now()
          AND (${contactId}::uuid IS NULL OR c.id=${contactId}::uuid)
          AND NOT EXISTS (SELECT 1 FROM icecream.connect_messages old WHERE old.contact_id=m.contact_id
            AND old.state IN ('queued','sending') AND (old.created_at,old.id)<(m.created_at,m.id))
        ORDER BY m.created_at,m.id LIMIT 1 FOR UPDATE OF m SKIP LOCKED
      )
      UPDATE icecream.connect_messages m SET state='sending',attempts=attempts+1,next_at=now()+interval '3 minutes'
      FROM candidate j WHERE m.id=j.id
      RETURNING m.id,m.body,m.buttons,m.attempts,m.contact_id,j.channel_id,j.peer,j.channel`;
    if (!job) break;
    let providerId:string;
    try {
      if (!channelEnabled(job.channel)) throw new Error("disabled");
      providerId = await sendExternal(job.channel_id,job.peer,job.body,job.buttons ?? undefined,job.id);
    } catch (error) {
      const wait=Number((error as {retryAfter?:number})?.retryAfter);
      const retry=Number.isFinite(wait) && wait>0 && wait<=3600 && job.attempts<3;
      await prisma.$executeRaw`UPDATE icecream.connect_messages
        SET state=${retry?"queued":"failed"},error_code=${retry?"rate_limit":"delivery_failed"},
          next_at=now()+make_interval(secs=>${retry?Math.ceil(wait):0}::int),buttons=CASE WHEN ${retry} THEN buttons ELSE NULL END
        WHERE id=${job.id}::uuid AND state='sending'`;
      if (!retry) await notify(job.contact_id,job.id,"Не удалось отправить сообщение. Проверьте подключение канала.");
      continue;
    }
    await prisma.$executeRaw`UPDATE icecream.connect_messages SET state='accepted',provider_id=${providerId},buttons=NULL,error_code=NULL
      WHERE id=${job.id}::uuid AND state='sending'`;
  }
}

export async function maintainConnect() {
  await prisma.$executeRaw`UPDATE icecream.connect_messages m SET state='failed',buttons=NULL,error_code='interrupted'
    FROM icecream.connect_contacts c JOIN icecream.connect_channels h ON h.id=c.channel_id
    WHERE m.contact_id=c.id AND ((m.state='sending' AND m.next_at<now()) OR (m.state='queued' AND h.status<>'connected'))`;
  await prisma.$executeRaw`DELETE FROM icecream.connect_links WHERE expires_at<now()`;
  await prisma.$executeRaw`DELETE FROM icecream.connect_receipts WHERE created_at<now()-interval '30 days'`;
  await drain(null,20);
}

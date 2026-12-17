import { z } from "zod";
import { requirePartner } from "@/lib/partner-studio-auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { openFile, ProviderError } from "@/lib/connect/providers";
import type { Attachment } from "@/lib/connect/types";

export async function GET(request:Request) {
  const auth = await requirePartner();
  if ("error" in auth) return auth.error;
  const limited = enforceRateLimit({key:"connect-file:"+auth.partner.id,limit:30,windowMs:60000});
  if (limited) return limited;
  const id = z.string().uuid().safeParse(new URL(request.url).searchParams.get("messageId")).data;
  if (!id) return new Response(null,{status:400});
  const [row] = await prisma.$queryRaw<{channel_id:string;attachment:Attachment}[]>`
    SELECT c.channel_id,m.attachment FROM icecream.connect_messages m JOIN icecream.connect_contacts c ON c.id=m.contact_id
    WHERE m.id=${id}::uuid AND c.partner_id=${auth.partner.id}::uuid AND m.kind='in'`;
  if (!row?.attachment?.fileId) return new Response(null,{status:404});
  try {
    const {name,fileId,size} = row.attachment;
    const file = await openFile(row.channel_id,fileId,size);
    return new Response(file,{headers:{
      "Content-Type":"application/octet-stream","X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store",
      "Content-Disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(name.replace(/[\/\\]/g,"_")).replace(/'/g,"%27")
    }});
  } catch (e) {
    return Response.json({error:e instanceof ProviderError ? e.message : "Файл недоступен."},{status:422});
  }
}

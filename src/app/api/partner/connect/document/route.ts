import { z } from "zod";

import { requirePartner } from "@/lib/partner-studio-auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { cloudWarning, documentLimit } from "@/lib/connect/provider-events";
import { ProviderError, sendDocument } from "@/lib/connect/providers";

export const dynamic = "force-dynamic";

const fail = (error: string, status = 400) => Response.json({ error }, { status });

/**
 * A document from the partner to the client, passed straight through to Telegram: the bytes are
 * streamed to the provider and never kept by ICECREAMMUSIC. Only the name and size stay in the chat.
 */
export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const limited = enforceRateLimit({ key: "connect-document:" + auth.partner.id, limit: 10, windowMs: 60000 });
  if (limited) return limited;
  const query = new URL(request.url).searchParams;
  const contactId = z.string().uuid().safeParse(query.get("contactId"));
  const orderId = z.string().uuid().optional().safeParse(query.get("orderId") ?? undefined);
  const name = z.string().trim().min(1).max(180).safeParse(query.get("name"));
  const size = Number(request.headers.get("content-length"));
  if (!contactId.success || !orderId.success || !name.success || !request.body) return fail("Проверьте файл.");
  if (!Number.isSafeInteger(size) || size <= 0) return fail("Не удалось определить размер файла.");
  if (size > documentLimit) return fail(cloudWarning, 413);

  const [contact] = await prisma.$queryRaw<{ id: string; channel_id: string; peer: string; channel: string }[]>`
    SELECT c.id,c.channel_id,c.peer,h.channel FROM icecream.connect_contacts c JOIN icecream.connect_channels h ON h.id=c.channel_id
    WHERE c.id=${contactId.data}::uuid AND c.partner_id=${auth.partner.id}::uuid`;
  if (!contact) return fail("Диалог не найден.", 404);
  if (contact.channel !== "telegram") return fail("Во VK пока можно отправить только ссылку на файл в облаке.", 409);
  if (orderId.data) {
    const [order] = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM icecream.connect_orders
      WHERE id=${orderId.data}::uuid AND contact_id=${contact.id}::uuid AND partner_id=${auth.partner.id}::uuid`;
    if (!order) return fail("Заказ не найден.", 404);
  }
  try {
    const providerId = await sendDocument(contact.channel_id, contact.peer, request.body, name.data, size);
    await prisma.$executeRaw`
      INSERT INTO icecream.connect_messages(contact_id,order_id,kind,body,state,provider_id,attachment)
      VALUES(${contact.id}::uuid,${orderId.data ?? null}::uuid,'out',${"Файл «" + name.data + "»"},'accepted',${providerId},
        ${JSON.stringify({ name: name.data, mime: "application/octet-stream", size })}::jsonb)`;
    await prisma.$executeRaw`UPDATE icecream.connect_contacts SET updated_at=clock_timestamp() WHERE id=${contact.id}::uuid`;
    return Response.json({ ok: true });
  } catch (error) {
    return fail(error instanceof ProviderError ? error.message : "Не удалось отправить файл.", 502);
  }
}

import { z } from "zod";

import { requirePartner } from "@/lib/partner-studio-auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { cloudWarning, documentLimits } from "@/lib/connect/provider-events";
import { ProviderError, sendDocument } from "@/lib/connect/providers";
import { nonce } from "@/lib/connect/links";
import { approvalButtons, recordSentFile, type OrderState } from "@/lib/connect/orders";
import { categories } from "@/lib/connect/types";
import { connectMasterExtension, partnerProjectStorageReady, removeConnectMaster, storeConnectMaster } from "@/lib/partner-project-storage";
import { rememberConnectMaster } from "@/lib/release-masters";

export const dynamic = "force-dynamic";

const fail = (error: string, status = 400) => Response.json({ error }, { status });
const text = (max: number) => z.string().trim().max(max);

/**
 * A file from the partner to the client, passed straight through to the studio's Telegram or VK bot:
 * the bytes are streamed to the provider; only a final master in WAV or FLAC is also kept by ICECREAMMUSIC,
 * privately, so the approved one can go into a release draft. Otherwise only the name and size stay in the chat. Sent within an order with a title, the file becomes a version of the order's materials;
 * a final master can ask the client to accept it with buttons.
 */
export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const limited = enforceRateLimit({ key: "connect-document:" + auth.partner.id, limit: 10, windowMs: 60000 });
  if (limited) return limited;
  const query = new URL(request.url).searchParams;
  const input = z.object({
    contactId: z.string().uuid(),
    orderId: z.string().uuid().optional(),
    name: text(180).min(1),
    title: text(120).optional(),
    category: z.enum(categories).optional(),
    comment: text(500).default(""),
    review: z.enum(["1"]).optional()
  }).safeParse(Object.fromEntries([...query].filter(([, value]) => value !== "")));
  const size = Number(request.headers.get("content-length"));
  if (!input.success || !request.body) return fail("Проверьте файл.");
  const { contactId, orderId, name, title, category, comment } = input.data;
  const review = input.data.review === "1";
  if (!Number.isSafeInteger(size) || size <= 0) return fail("Не удалось определить размер файла.");

  const [contact] = await prisma.$queryRaw<{ id: string; channel_id: string; peer: string; channel: "telegram" | "vk" | string }[]>`
    SELECT c.id,c.channel_id,c.peer,h.channel FROM icecream.connect_contacts c JOIN icecream.connect_channels h ON h.id=c.channel_id
    WHERE c.id=${contactId}::uuid AND c.partner_id=${auth.partner.id}::uuid`;
  if (!contact) return fail("Диалог не найден.", 404);
  if (contact.channel !== "telegram" && contact.channel !== "vk") return fail("Файлы отправляются только через Telegram или VK.", 409);
  if (size > documentLimits[contact.channel]) return fail(cloudWarning, 413);

  let order: OrderState | undefined;
  if (orderId) {
    [order] = await prisma.$queryRaw<OrderState[]>`SELECT * FROM icecream.connect_orders
      WHERE id=${orderId}::uuid AND contact_id=${contact.id}::uuid AND partner_id=${auth.partner.id}::uuid`;
    if (!order) return fail("Заказ не найден.", 404);
  }
  const version = order && title && category;
  if (version) {
    if (["completed", "cancelled"].includes(order!.status)) return fail("Заказ закрыт.", 409);
    if (order!.status === "approved") return fail("Результат уже принят.", 409);
  }
  if (review && (!version || category !== "Финальный мастер")) return fail("Подтверждение можно попросить только для финального мастера.");
  if (review && order!.status === "in_review") return fail("Заказ уже на согласовании.", 409);

  let caption = "";
  if (version) {
    const [last] = await prisma.$queryRaw<{ version: number | null }[]>`SELECT MAX(version) AS version
      FROM icecream.connect_materials WHERE order_id=${order!.id}::uuid AND category=${category}`;
    caption = [
      `${order!.title} · ${title}`,
      `${category}, версия ${(last?.version ?? 0) + 1}`,
      comment,
      review ? "Послушайте и подтвердите результат кнопкой ниже в течение 7 дней." : "Послушайте и напишите в этот чат, если нужно что-то поправить."
    ].filter(Boolean).join("\n");
  }
  const code = review ? nonce() : null;
  // A final master in WAV or FLAC is also kept by us, so that once approved it goes straight into a release draft.
  const keep = Boolean(version && category === "Финальный мастер" && connectMasterExtension(name) && partnerProjectStorageReady());
  const [toMessenger, toStorage] = keep ? request.body.tee() : [request.body, null];
  const stored = toStorage
    ? storeConnectMaster({ orderId: order!.id, fileName: name, sizeBytes: size, body: toStorage }).catch((error: unknown) => {
      console.warn("[connect-document] master not kept", error instanceof Error ? error.message : "unknown");
      return null;
    })
    : Promise.resolve(null);
  try {
    const [providerId, master] = await Promise.all([
      sendDocument(contact.channel_id, contact.peer, toMessenger, name, size, {
        caption, buttons: code ? approvalButtons(code) : undefined
      }).catch(async (error: unknown) => {
        const kept = await stored;
        if (kept) await removeConnectMaster({ orderId: order!.id, key: kept.key }).catch(() => undefined);
        throw error;
      }),
      stored
    ]);
    await prisma.$transaction(async (db) => {
      await db.$executeRaw`
        INSERT INTO icecream.connect_messages(contact_id,order_id,kind,body,state,provider_id,attachment)
        VALUES(${contact.id}::uuid,${orderId ?? null}::uuid,'out',${caption || "Файл «" + name + "»"},'accepted',${providerId},
          ${JSON.stringify({ name, mime: "application/octet-stream", size })}::jsonb)`;
      if (version) {
        const materialId = await recordSentFile(db, order!, { title: title!, category: category!, comment, providerId }, code);
        if (master) await rememberConnectMaster(db, materialId, { orderId: order!.id, key: master.key, fileName: name, sizeBytes: master.sizeBytes, contentType: master.contentType });
      }
      await db.$executeRaw`UPDATE icecream.connect_contacts SET updated_at=clock_timestamp(),unread=0 WHERE id=${contact.id}::uuid`;
    });
    return Response.json({ ok: true });
  } catch (error) {
    return fail(error instanceof ProviderError ? error.message : "Не удалось отправить файл.", 502);
  }
}

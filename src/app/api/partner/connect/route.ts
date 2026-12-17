import { z } from "zod";

import { requirePartner } from "@/lib/partner-studio-auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { ConnectError, actionSchema } from "@/lib/connect/orders";
import { boundedJson } from "@/lib/connect/provider-events";
import { ProviderError } from "@/lib/connect/providers";
import { act, conversations, detail } from "@/lib/connect/service";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers });

/** The dialog list, or one dialog with ?contactId= (older messages with &before=). */
export async function GET(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const query = new URL(request.url).searchParams;
  const contactId = query.get("contactId");
  try {
    if (!contactId) return Response.json({ conversations: await conversations(auth.partner.id) }, { headers });
    const id = z.string().uuid().safeParse(contactId);
    const before = z.string().datetime().optional().safeParse(query.get("before") ?? undefined);
    if (!id.success || !before.success) return fail("Диалог не найден.", 404);
    return Response.json(await detail(auth.partner.id, id.data, before.data), { headers });
  } catch (error) {
    if (error instanceof ConnectError) return fail(error.message, 404);
    console.error("[partner/connect] read failed", error instanceof Error ? error.name : "error");
    return fail("Сервис временно недоступен.", 500);
  }
}

export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const limited = enforceRateLimit({ key: "connect-act:" + auth.partner.id, limit: 120, windowMs: 60000 });
  if (limited) return limited;
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return fail("Ожидается JSON.", 415);
  const parsed = actionSchema.safeParse(await boundedJson(request, 32 * 1024));
  if (!parsed.success) return fail("Проверьте сообщение или данные заказа.");
  try {
    const result = await act(auth.partner.id, parsed.data);
    return Response.json({ ok: true, ...result }, { headers });
  } catch (error) {
    if (error instanceof ConnectError || error instanceof ProviderError) return fail(error.message, 409);
    console.error("[partner/connect] action failed", error instanceof Error ? error.name : "error");
    return fail("Не удалось выполнить действие. Повторите попытку.", 500);
  }
}

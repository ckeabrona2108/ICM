import { NextResponse } from "next/server";
import { z } from "zod";

import { partnerRequestMutationSchema, requestGroupSchema, requestStatusSchema } from "@/lib/partner-request-schema";
import { listPartnerRequests, updatePartnerRequest } from "@/lib/partner-requests";
import { ShowcaseError } from "@/lib/partner-showcase";
import { requirePartner } from "@/lib/partner-studio-auth";

const NO_STORE = { "Cache-Control": "no-store" };
const querySchema = z.object({
  status: requestStatusSchema.optional(),
  group: requestGroupSchema.optional(),
  cursor: z.string().uuid().optional()
});

function enabled() {
  return process.env.PARTNERS_V2_ENABLED === "true" && process.env.PARTNER_REQUESTS_ENABLED === "true";
}

export async function GET(request: Request) {
  if (!enabled()) return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const query = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({ status: query.get("status") || undefined, group: query.get("group") || undefined, cursor: query.get("cursor") || undefined });
  if (!parsed.success) return NextResponse.json({ error: "Проверьте фильтр и страницу." }, { status: 400, headers: NO_STORE });
  try {
    const result = await listPartnerRequests(auth.partner.id, parsed.data.status, parsed.data.cursor, parsed.data.group);
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ShowcaseError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    }
    console.error("[partner/requests] inbox read failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Не удалось загрузить заявки." }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(request: Request) {
  if (!enabled()) return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Ожидается JSON." }, { status: 415, headers: NO_STORE });
  }
  const parsed = partnerRequestMutationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте поля." }, { status: 400, headers: NO_STORE });
  try {
    await updatePartnerRequest(auth.partner, parsed.data);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ShowcaseError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    }
    console.error("[partner/requests] update failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Не удалось сохранить заявку." }, { status: 500, headers: NO_STORE });
  }
}

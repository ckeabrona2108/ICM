import { NextResponse } from "next/server";
import { z } from "zod";

import { deliverBeatSale } from "@/lib/beat-store";
import { ShowcaseError } from "@/lib/partner-showcase";
import { requirePartner } from "@/lib/partner-studio-auth";

export const dynamic = "force-dynamic";
const schema = z.object({ requestId: z.string().uuid(), action: z.literal("deliver") });

/** «Оплачено — выдать файлы»: the partner got the money, the buyer gets the files and the licence. */
export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Заявка не найдена." }, { status: 400 });
  try {
    return NextResponse.json(await deliverBeatSale(parsed.data.requestId, { partnerId: auth.partner.id }), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ShowcaseError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[partner/beats] delivery failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Не удалось выдать файлы." }, { status: 500 });
  }
}

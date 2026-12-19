import { NextResponse } from "next/server";
import { z } from "zod";

import { complainAboutBeatOrder } from "@/lib/beat-store";
import { ShowcaseError } from "@/lib/partner-showcase";
import { enforceRateLimit, getRequestIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
const schema = z.object({ action: z.literal("complain"), note: z.string().trim().max(1500).default("") });

/** «Оплатил, но не получил»: the buyer tells the partner and the admin. */
export async function POST(request: Request, { params }: { params: { token: string } }) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const rate = enforceRateLimit({ key: `beat-complaint:${getRequestIp(request)}`, limit: 5, windowMs: 60 * 60_000 });
  if (rate) return rate;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте сообщение." }, { status: 400 });
  try {
    await complainAboutBeatOrder(params.token, parsed.data.note);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ShowcaseError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[beat-orders] complaint failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Не удалось отправить сообщение." }, { status: 500 });
  }
}

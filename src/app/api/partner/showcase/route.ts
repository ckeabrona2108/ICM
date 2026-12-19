import { NextResponse } from "next/server";

import { forgetBeat } from "@/lib/beat-store";
import { requirePartner } from "@/lib/partner-studio-auth";
import { ShowcaseError, readShowcaseCabinet, updateShowcase } from "@/lib/partner-showcase";
import { showcaseMutationSchema } from "@/lib/partner-showcase-schema";

export const dynamic = "force-dynamic";

export async function GET() {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  return NextResponse.json(await readShowcaseCabinet(auth.partner.id), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Ожидается JSON." }, { status: 415 });
  }
  const parsed = showcaseMutationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Проверьте поля." }, { status: 400 });
  }
  try {
    const result = await updateShowcase(auth.partner, parsed.data);
    // A deleted work takes its beat files along; their sales keep a record.
    if (parsed.data.action === "deletePortfolio") await forgetBeat(auth.partner.id, parsed.data.id).catch(() => undefined);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ShowcaseError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[partner/showcase] mutation failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Не удалось сохранить витрину." }, { status: 500 });
  }
}

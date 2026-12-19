import { NextResponse } from "next/server";
import { z } from "zod";

import { deletePartnerBeat, listPartnerBeats, savePartnerBeat, saveBeatSettings } from "@/lib/beat-store";
import { ShowcaseError } from "@/lib/partner-showcase";
import { beatInputSchema, beatSettingsInputSchema } from "@/lib/partner-showcase-schema";
import { requirePartner } from "@/lib/partner-studio-auth";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

const mutationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), id: z.string().uuid().optional(), beat: beatInputSchema }),
  z.object({ action: z.literal("delete"), id: z.string().uuid() }),
  z.object({ action: z.literal("settings"), settings: beatSettingsInputSchema })
]);

/** «Мои биты»: the partner's beats with their files, the licences and the sale rules. */
export async function GET() {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  return NextResponse.json(await listPartnerBeats(auth.partner.id), { headers: NO_STORE });
}

export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const parsed = mutationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Проверьте поля." }, { status: 400, headers: NO_STORE });
  }
  try {
    const input = parsed.data;
    if (input.action === "save") return NextResponse.json({ beat: await savePartnerBeat(auth.partner.id, input.id, input.beat) }, { headers: NO_STORE });
    if (input.action === "delete") {
      await deletePartnerBeat(auth.partner.id, input.id);
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }
    return NextResponse.json({ settings: await saveBeatSettings(auth.partner.id, input.settings) }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ShowcaseError) return NextResponse.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    console.error("[partner/beats] action failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Не удалось сохранить." }, { status: 500, headers: NO_STORE });
  }
}

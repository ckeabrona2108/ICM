import { NextResponse } from "next/server";

import { boundedJson } from "@/lib/connect/provider-events";
import { cabinetDefaults } from "@/lib/partner-appearance";
import { appearanceSchema, readCabinetAppearance, saveCabinetAppearance } from "@/lib/partner-appearance-server";
import { requirePartner } from "@/lib/partner-studio-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const forbidden = "Оформление доступно только в активном партнёрском кабинете.";

export async function GET() {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner(forbidden);
  if ("error" in auth) return auth.error;
  const appearance = await readCabinetAppearance(prisma, auth.partner);
  return NextResponse.json({ appearance, defaults: cabinetDefaults(auth.partner), brand: auth.partner.brandName }, { headers });
}

export async function PUT(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner(forbidden);
  if ("error" in auth) return auth.error;
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Ожидается JSON." }, { status: 415 });
  }
  const parsed = appearanceSchema(auth.partner).safeParse(await boundedJson(request, 16 * 1024));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте параметры оформления и фотографии." }, { status: 400 });
  await saveCabinetAppearance(prisma, auth.partner, parsed.data);
  return NextResponse.json({ appearance: parsed.data }, { headers });
}

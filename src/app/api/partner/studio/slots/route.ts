import { NextResponse } from "next/server";

import { requireStudioPartner } from "@/lib/partner-studio-auth";
import { addPartnerSlots, isStudioTableMissing, listPartnerSlots, PartnerStudioError, removeFreeSlotsOnDay } from "@/lib/partner-studio";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

function failure(error: unknown, fallback: string) {
  if (error instanceof PartnerStudioError) return NextResponse.json({ error: error.message }, { status: 400 });
  if (isStudioTableMissing(error)) {
    return NextResponse.json({ error: "Запись на студию заработает после обновления базы." }, { status: 503 });
  }
  console.error("[partner/studio/slots]", fallback, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Opens windows: { dates: ["2026-12-20", …], times: "12:00, 15:00", minutes: 120 }. */
export async function POST(request: Request) {
  const auth = await requireStudioPartner();
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const dates = Array.isArray(body?.dates) ? body.dates.map(String) : body?.date ? [String(body.date)] : [];
  try {
    const added = await addPartnerSlots(prisma, {
      partnerId: auth.partner.id,
      dates,
      times: String(body?.times ?? ""),
      minutes: Number(body?.minutes)
    });
    return NextResponse.json({ added, slots: await listPartnerSlots(prisma, auth.partner.id) });
  } catch (error) {
    return failure(error, "Не удалось открыть окна.");
  }
}

/** Closes a day: removes its free windows, bookings stay. ?date=2026-12-20 */
export async function DELETE(request: Request) {
  const auth = await requireStudioPartner();
  if ("error" in auth) return auth.error;
  const date = new URL(request.url).searchParams.get("date") ?? "";
  try {
    const removed = await removeFreeSlotsOnDay(prisma, { partnerId: auth.partner.id, date });
    return NextResponse.json({ removed, slots: await listPartnerSlots(prisma, auth.partner.id) });
  } catch (error) {
    return failure(error, "Не удалось закрыть день.");
  }
}

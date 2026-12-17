import { NextResponse } from "next/server";

import { requireStudioPartner } from "@/lib/partner-studio-auth";
import { listPartnerSlots, PartnerStudioError, type StudioSlotAction, updatePartnerSlot } from "@/lib/partner-studio";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const ACTIONS: StudioSlotAction[] = ["confirm", "cancel", "remove", "done", "no_show", "note"];

/** { action, note? } on one of the partner's windows: confirm, cancel, remove, done, no_show or note. */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireStudioPartner();
  if ("error" in auth) return auth.error;
  if (!/^[0-9a-f-]{36}$/iu.test(params.id)) return NextResponse.json({ error: "Окно не найдено." }, { status: 404 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = ACTIONS.find((item) => item === body?.action);
  if (!action) return NextResponse.json({ error: "Неизвестное действие." }, { status: 400 });
  try {
    await updatePartnerSlot(prisma, { partnerId: auth.partner.id, slotId: params.id, action, note: body?.note });
    return NextResponse.json({ slots: await listPartnerSlots(prisma, auth.partner.id) });
  } catch (error) {
    if (error instanceof PartnerStudioError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[partner/studio/slots] update failed", error);
    return NextResponse.json({ error: "Не удалось изменить окно." }, { status: 500 });
  }
}

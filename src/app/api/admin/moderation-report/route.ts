import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminSession } from "@/lib/admin-api-auth";
import { assignShipments, ShipmentAssignError } from "@/lib/moderation-report";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const schema = z.union([
  z.object({ moderatorId: z.string().uuid().nullable(), shipmentId: z.string().uuid() }),
  z.object({ moderatorId: z.string().uuid().nullable(), releaseIds: z.array(z.string().uuid()).min(1).max(500) })
]);

/** An admin marks who shipped the releases. Moderators cannot: it is their own count. */
export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Выберите модератора и релизы." }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, count: await assignShipments(prisma, parsed.data) });
  } catch (error) {
    if (error instanceof ShipmentAssignError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[admin/moderation-report] assign failed", error);
    return NextResponse.json({ error: "Не удалось сохранить. Попробуйте ещё раз." }, { status: 500 });
  }
}

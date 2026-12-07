import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminSession } from "@/lib/admin-api-auth";
import {
  LuckyWheelError,
  activateLuckyWheelMonth,
  reissueLuckyWheelCode,
  setLuckyWheelPrizeFulfilled,
  updateLuckyWheelSettings
} from "@/lib/lucky-wheel";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
const schema = z.object({
  enabled: z.boolean(),
  startsOn: day,
  endsOn: day,
  prizesExpireOn: day,
  tokenBudget: z.number().int().min(0).max(10_000_000),
  prizeLimits: z.record(z.string(), z.number().int().min(0).max(10_000))
});

export async function PUT(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте поля" }, { status: 400 });
  if (parsed.data.endsOn < parsed.data.startsOn) {
    return NextResponse.json({ error: "Конец акции раньше начала" }, { status: 400 });
  }
  try {
    await updateLuckyWheelSettings(prisma, parsed.data);
  } catch (error) {
    if (error instanceof LuckyWheelError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  }
  return NextResponse.json({ ok: true });
}

// Fixing a prize for an artist by hand: switch on a won month, a new release code, cartoon done.
export async function PATCH(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const parsed = z
    .discriminatedUnion("action", [
      z.object({ action: z.literal("done"), giftId: z.string().uuid(), done: z.boolean() }),
      z.object({ action: z.literal("activate"), userId: z.string().uuid(), giftId: z.string().min(1).max(64) }),
      z.object({ action: z.literal("reissue"), userId: z.string().uuid(), giftId: z.string().min(1).max(64) })
    ])
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте поля" }, { status: 400 });
  const input = parsed.data;
  try {
    if (input.action === "done") {
      await setLuckyWheelPrizeFulfilled(prisma, input.giftId, input.done);
      return NextResponse.json({ ok: true });
    }
    if (input.action === "activate") {
      await activateLuckyWheelMonth(prisma, input.userId, input.giftId, { byAdmin: true });
      return NextResponse.json({ ok: true });
    }
    const { code } = await reissueLuckyWheelCode(prisma, input.userId, input.giftId);
    return NextResponse.json({ ok: true, code });
  } catch (error) {
    if (error instanceof LuckyWheelError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[admin/lucky-wheel] fix failed", { input, error });
    return NextResponse.json({ error: "Не получилось" }, { status: 500 });
  }
}

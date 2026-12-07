import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import {
  LuckyWheelError,
  claimLuckyWheelStep,
  getLuckyWheelOverview,
  activateLuckyWheelMonth,
  setLuckyWheelReminders,
  spinLuckyWheel
} from "@/lib/lucky-wheel";
import { demoNextDay, isLuckyWheelDemo } from "@/lib/lucky-wheel-demo";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Demo only: the popup opening again after a spin is the next day.
  const params = new URL(request.url).searchParams;
  if (isLuckyWheelDemo() && params.get("entry") === "1") demoNextDay(session.user.id, params.get("skip") === "1");
  return NextResponse.json(await getLuckyWheelOverview(prisma, session.user.id));
}

// The prize is chosen here; the wheel on the page only turns to the sector it gets back.
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = session.user.id;
  const limited = enforceRateLimit({ key: `lucky-wheel:${userId}`, limit: 10, windowMs: 60_000 });
  if (limited) return limited;

  const body = (await request.json().catch(() => ({}))) as { action?: string; day?: string; giftId?: string; days?: number; off?: boolean };
  try {
    switch (body.action) {
      case "spin":
        return NextResponse.json({
          ok: true,
          result: await spinLuckyWheel(prisma, userId, typeof body.day === "string" ? body.day : null)
        });
      case "activate":
        return NextResponse.json({ ok: true, result: await activateLuckyWheelMonth(prisma, userId, String(body.giftId ?? "")) });
      case "claim":
        return NextResponse.json({ ok: true, result: await claimLuckyWheelStep(prisma, userId, Number(body.days)) });
      case "reminders":
        await setLuckyWheelReminders(prisma, userId, Boolean(body.off));
        return NextResponse.json({ ok: true });
      default:
        return NextResponse.json({ error: "Неизвестное действие" }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof LuckyWheelError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[lucky-wheel] action failed", { action: body.action, userId, error });
    return NextResponse.json({ error: "Не получилось. Попробуй ещё раз через минуту." }, { status: 500 });
  }
}

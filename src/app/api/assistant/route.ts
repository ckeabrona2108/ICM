import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { getAssistantState, sendAssistantMessage } from "@/lib/artist-assistant";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** The artist's assistant conversation and today's usage (PRO and ENTERPRISE only). */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const state = await getAssistantState(prisma, session.user.id);
    return NextResponse.json(state, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[artist-assistant] state_error", {
      error: error instanceof Error ? error.message : String(error ?? "unknown")
    });
    return NextResponse.json({ error: "Не удалось загрузить помощника." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limited = enforceRateLimit({
    key: `assistant:${session.user.id}`,
    limit: 8,
    windowMs: 60_000
  });
  if (limited) return limited;

  const payload = (await request.json().catch(() => null)) as { prompt?: unknown } | null;
  const prompt = typeof payload?.prompt === "string" ? payload.prompt : "";

  try {
    const result = await sendAssistantMessage({ prisma, userId: session.user.id, prompt });
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, usedToday: result.usedToday, dailyLimit: result.dailyLimit },
        { status: result.status }
      );
    }
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[artist-assistant] send_error", {
      error: error instanceof Error ? error.message : String(error ?? "unknown")
    });
    return NextResponse.json({ error: "Помощник сейчас не ответил. Попробуйте ещё раз чуть позже." }, { status: 500 });
  }
}

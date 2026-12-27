import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { endSignIns } from "@/lib/sign-in-revocation";

export const dynamic = "force-dynamic";

/** "Sign out on all devices": every sign-in of the cabinet ends, this one included. */
export async function DELETE() {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const limited = enforceRateLimit({ key: `security:sessions:${userId}`, limit: 10, windowMs: 60 * 60_000 });
  if (limited) return limited;

  try {
    await endSignIns(prisma, userId);
  } catch (error) {
    console.error("[security/sessions] sign-out failed", error);
    return NextResponse.json({ error: "Не получилось выйти. Попробуйте ещё раз." }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}

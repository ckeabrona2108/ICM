import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { PartnerPlatformError, signPartnerPlatformContract } from "@/lib/partner-platform";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function clientIp(request: Request): string | null {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || null;
}

/** { signedName, agree }: an artist of a partner platform signs the partner's contract. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceRateLimit({ key: `label-contract:${session.user.id}`, limit: 10, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { signedName?: unknown; agree?: unknown } | null;
  try {
    await signPartnerPlatformContract(prisma, { userId: session.user.id, signedName: body?.signedName, agree: body?.agree, ip: clientIp(request) });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[label] contract sign failed", { userId: session.user.id, error });
    return NextResponse.json({ error: "Не удалось подписать. Попробуйте ещё раз." }, { status: 500 });
  }
}

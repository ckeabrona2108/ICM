import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getPartnerPlatformMember, PartnerPlatformError } from "@/lib/partner-platform";
import { readPayoutMarks, setReleaseSplits } from "@/lib/partner-platform-payouts";
import { notifySplitParticipantsSafe } from "@/lib/partner-platform-split-notify";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** The artist's own release on this label: sent to the label already, or still his draft in the wizard. */
async function ownRelease(releaseId: string, partnerId: string, userId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/iu.test(releaseId)) return false;
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id::text AS id FROM icecream.release
      WHERE id::text = $1
        AND ((roles->'partnerPlatform'->>'partnerId' = $2 AND roles->'partnerPlatform'->>'artistUserId' = $3)
          OR ("userId"::text = $3 AND roles->'partnerPlatform' IS NULL))
      LIMIT 1`,
    releaseId,
    partnerId,
    userId
  );
  return rows.length > 0;
}

/** ?releaseId: the participants already set (the wizard shows them). */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const member = await getPartnerPlatformMember(prisma, session.user.id);
  if (!member) return NextResponse.json({ error: "Вы не артист лейбла." }, { status: 403 });
  const releaseId = new URL(request.url).searchParams.get("releaseId") ?? "";
  if (!(await ownRelease(releaseId, member.partnerId, session.user.id))) return NextResponse.json({ splits: [] });
  const marks = await readPayoutMarks(prisma, member.partnerId);
  return NextResponse.json({ splits: marks.splits[releaseId] ?? [] }, { headers: { "Cache-Control": "no-store" } });
}

/** { releaseId, splits }: the artist shares his money from his own release with its participants; new ones get a letter. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const member = await getPartnerPlatformMember(prisma, session.user.id);
  if (!member) return NextResponse.json({ error: "Вы не артист лейбла." }, { status: 403 });
  const limited = enforceRateLimit({ key: `label-splits:${session.user.id}`, limit: 30, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { releaseId?: unknown; splits?: unknown } | null;
  const releaseId = typeof body?.releaseId === "string" ? body.releaseId : "";
  if (!(await ownRelease(releaseId, member.partnerId, session.user.id))) return NextResponse.json({ error: "Релиз не найден." }, { status: 404 });
  const own = (session.user.email ?? "").toLowerCase();
  const raw = Array.isArray(body?.splits) ? (body.splits as Array<{ email?: unknown }>) : [];
  if (own && raw.some((split) => typeof split?.email === "string" && split.email.trim().toLowerCase() === own)) {
    return NextResponse.json({ error: "Себя указывать не нужно: всё, что не ушло участникам, и так ваше." }, { status: 400 });
  }
  try {
    const { splits, invited } = await setReleaseSplits(prisma, { partnerId: member.partnerId, userId: session.user.id, releaseId, splits: body?.splits });
    const notified = await notifySplitParticipantsSafe(prisma, { partnerId: member.partnerId, releaseId, invited });
    return NextResponse.json({ ok: true, splits, invited: invited.length, notified });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { canManageReleasesSession } from "@/lib/admin-release-service";
import { prisma } from "@/lib/prisma";
import { decideVideoShot, isVideoShotRejectReason, listVideoShotQueue } from "@/lib/video-shot-review";

export const dynamic = "force-dynamic";

const DECISIONS = new Set(["pending", "sent", "published", "rejected"]);

async function allowed() {
  const session = await getServerSession(authOptions);
  if (!session) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) } as const;
  if (!(await canManageReleasesSession({ prisma, userId: session.user.id, role: session.user.role }))) {
    return { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) } as const;
  }
  return { adminId: session.user.id } as const;
}

export async function GET() {
  const access = await allowed();
  if ("response" in access) return access.response;
  return NextResponse.json({ items: await listVideoShotQueue(prisma) });
}

/** { releaseId, trackId, file, decision: pending|sent|published|rejected, reason?, comment? } */
export async function POST(request: Request) {
  const access = await allowed();
  if ("response" in access) return access.response;
  const payload = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const releaseId = typeof payload?.releaseId === "string" ? payload.releaseId.trim() : "";
  const trackId = typeof payload?.trackId === "string" ? payload.trackId.trim() : "";
  const file = typeof payload?.file === "string" ? payload.file.trim() : "";
  const decision = typeof payload?.decision === "string" ? payload.decision : "";
  if (!releaseId || !trackId || !file || !DECISIONS.has(decision)) {
    return NextResponse.json({ error: "Некорректный запрос." }, { status: 400 });
  }
  const result = await decideVideoShot({
    prisma,
    adminId: access.adminId,
    releaseId,
    trackId,
    file,
    decision: decision as "pending" | "sent" | "published" | "rejected",
    reason: isVideoShotRejectReason(payload?.reason) ? payload.reason : undefined,
    comment: typeof payload?.comment === "string" ? payload.comment : undefined
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, items: await listVideoShotQueue(prisma) });
}

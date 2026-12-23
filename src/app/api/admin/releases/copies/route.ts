import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { canManageReleasesSession } from "@/lib/admin-release-service";
import { prisma } from "@/lib/prisma";
import { hideReleaseCopy, loadReleaseCopyAudit } from "@/lib/release-copy-audit";

export const dynamic = "force-dynamic";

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
  return NextResponse.json({ issues: await loadReleaseCopyAudit(prisma) });
}

/** Hides one duplicate: { releaseId }. */
export async function POST(request: Request) {
  const access = await allowed();
  if ("response" in access) return access.response;
  const payload = (await request.json().catch(() => null)) as { releaseId?: unknown } | null;
  const releaseId = typeof payload?.releaseId === "string" ? payload.releaseId.trim() : "";
  if (!releaseId) return NextResponse.json({ error: "releaseId is required" }, { status: 400 });
  const result = await hideReleaseCopy({ prisma, adminId: access.adminId, releaseId });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 404 });
  return NextResponse.json({ ok: true, issues: await loadReleaseCopyAudit(prisma) });
}

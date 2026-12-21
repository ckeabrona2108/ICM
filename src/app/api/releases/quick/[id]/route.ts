import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { releaseSubmissionDataSchema } from "@/lib/release-policy";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

/** «Быстрый выпуск»: the saved draft (with the approved master already in it) the short form fills in. */
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Войдите в аккаунт." }, { status: 401, headers });
  if (!/^[0-9a-f-]{36}$/u.test(params.id)) return new Response(null, { status: 404, headers });
  const release = await prisma.release.findFirst({
    where: { id: params.id, userId: session.user.id }, select: { id: true, status: true, roles: true }
  });
  if (!release) return NextResponse.json({ error: "Черновик не найден." }, { status: 404, headers });
  if (getReleaseLifecycleStatus(release.status, release.roles) !== "draft") {
    return NextResponse.json({ error: "Релиз уже отправлен.", sent: true }, { status: 409, headers });
  }
  const roles = release.roles && typeof release.roles === "object" && !Array.isArray(release.roles) ? release.roles as Record<string, unknown> : {};
  const parsed = releaseSubmissionDataSchema.safeParse(roles.submissionData);
  if (!parsed.success) return NextResponse.json({ error: "Черновик повреждён — откройте полный мастер релиза." }, { status: 409, headers });
  return NextResponse.json({ releaseId: release.id, data: parsed.data }, { headers });
}

import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageReleasesSession } from "@/lib/admin-release-service";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { setReleaseZvonkoLink } from "@/lib/zvonko-link-service";

export const dynamic = "force-dynamic";

/** Saves (or clears, with an empty url) the release's Zvonko smart link and pulls its store links right away. */
export async function POST(request: Request, context: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!(await canManageReleasesSession({ prisma, userId: session.user.id, role: session.user.role }))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const releaseId = context.params.id?.trim();
  if (!releaseId) {
    return NextResponse.json({ error: "Release id is required" }, { status: 400 });
  }

  const payload = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const url = typeof payload?.url === "string" ? payload.url : "";
  const result = await setReleaseZvonkoLink({ releaseId, url });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.error === "Релиз не найден" ? 404 : 400 });
  }
  return NextResponse.json({
    ok: true,
    zvonko: result.state,
    added: result.import?.ok ? result.import.added : [],
    warning: result.import && !result.import.ok ? result.import.error : null
  });
}

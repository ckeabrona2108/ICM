import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { createAdminLog } from "@/lib/admin-log-service";
import { canManageReleasesSession } from "@/lib/admin-release-service";
import { authOptions } from "@/lib/auth";
import { GutError, isGutTableMissing, readReleaseGuts, setReleaseGuts, setReleaseInZvonko } from "@/lib/gut/registry";
import { prisma } from "@/lib/prisma";

/** The codes of the release and whether Zvonko has them: asked when it is sent back for changes. */
export async function GET(_request: Request, context: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await canManageReleasesSession({ prisma, userId: session.user.id, role: session.user.role }))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const releaseId = context.params.id?.trim() ?? "";
  if (!/^[0-9a-f-]{36}$/iu.test(releaseId)) return NextResponse.json({ error: "Релиз не найден." }, { status: 404 });
  try {
    return NextResponse.json({ guts: await readReleaseGuts(prisma, releaseId) });
  } catch (error) {
    if (error instanceof GutError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (!isGutTableMissing(error)) console.error("[admin/release-gut] codes unavailable", error);
    return NextResponse.json({ error: "Коды недоступны." }, { status: 500 });
  }
}

/** GUT codes of a release's tracks: { codes: { trackId: "GUT200100" } } sets them, { issue: true } gives new ones, { inZvonko: true } keeps them for good. */
export async function PUT(request: Request, context: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await canManageReleasesSession({ prisma, userId: session.user.id, role: session.user.role }))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const releaseId = context.params.id?.trim() ?? "";
  if (!/^[0-9a-f-]{36}$/iu.test(releaseId)) return NextResponse.json({ error: "Релиз не найден." }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { codes?: unknown; issue?: unknown; inZvonko?: unknown } | null;
  const actor = { id: session.user.id, name: session.user.name || session.user.email || "Админ" };
  try {
    if (typeof body?.inZvonko === "boolean") {
      await setReleaseInZvonko(prisma, { releaseId, value: body.inZvonko, actor });
    } else if (body?.issue !== true) {
      if (!body?.codes || typeof body.codes !== "object" || Array.isArray(body.codes)) return NextResponse.json({ error: "Нет кодов." }, { status: 400 });
      await setReleaseGuts(prisma, { releaseId, codes: body.codes as Record<string, unknown>, actor });
    }
    const guts = await readReleaseGuts(prisma, releaseId, body?.issue === true ? actor : null);
    await createAdminLog(prisma, {
      adminId: session.user.id,
      action: body?.issue === true ? "release_gut_issue" : "release_gut_update",
      targetType: "release",
      targetId: releaseId,
      newValue: Object.fromEntries(guts.tracks.map((track) => [track.id, track.code]))
    });
    return NextResponse.json({ ok: true, guts });
  } catch (error) {
    if (error instanceof GutError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[admin/release-gut] failed", error);
    return NextResponse.json({ error: "Не удалось сохранить коды." }, { status: 500 });
  }
}

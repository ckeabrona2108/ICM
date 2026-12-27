import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { GutError, findReleasesForGut } from "@/lib/gut/registry";
import { prisma } from "@/lib/prisma";
import { isModerationStaff } from "@/lib/staff-role";

export const dynamic = "force-dynamic";

/** Releases a code of the old sheet may belong to. Admins and moderators. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isModerationStaff(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  try {
    const releases = await findReleasesForGut(prisma, { number: Number(params.get("number")), query: params.get("q") ?? "" });
    return NextResponse.json({ releases });
  } catch (error) {
    if (error instanceof GutError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[admin/gut/releases] failed", error);
    return NextResponse.json({ error: "Не удалось найти релизы." }, { status: 500 });
  }
}

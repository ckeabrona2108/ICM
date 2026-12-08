import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { readCabinetNotice, readNoticeAudience, writeCabinetNotice } from "@/lib/cabinet-notice";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (session.user.role !== "ADMIN") return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { session };
}

/** ?audience=partners works with the partner-only notice; without it, the one for everyone. */
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const audience = readNoticeAudience(new URL(request.url).searchParams.get("audience"));
  return NextResponse.json({ notice: await readCabinetNotice(prisma, audience) });
}

export async function PUT(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  const payload = await request.json().catch(() => null);
  try {
    const audience = readNoticeAudience(new URL(request.url).searchParams.get("audience"));
    const notice = await writeCabinetNotice({ prisma, adminId: auth.session.user.id, notice: payload, audience });
    return NextResponse.json({ notice });
  } catch (error) {
    console.error("[cabinet-notice] save failed", error);
    return NextResponse.json({ error: "Не удалось сохранить объявление." }, { status: 500 });
  }
}

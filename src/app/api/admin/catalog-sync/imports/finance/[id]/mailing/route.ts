import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { ImportMailingError, getImportMailing, resumeImportMailingIfStale, startImportMailing, stopImportMailing } from "@/lib/finance-import-mailing";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

async function admin() {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (session.user.role !== "ADMIN") return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { adminId: session.user.id };
}

/** Who of this import's artists got the report and the act, and what each report withholds. */
export async function GET(_request: Request, context: RouteContext) {
  const access = await admin();
  if ("error" in access) return access.error;
  const { id } = await context.params;
  await resumeImportMailingIfStale(prisma, id).catch(() => undefined);
  const view = await getImportMailing(prisma, id);
  if (!view) return NextResponse.json({ error: "Загрузка не найдена." }, { status: 404 });
  return NextResponse.json(view);
}

/** { action: "start" | "retry" | "stop" } */
export async function POST(request: Request, context: RouteContext) {
  const access = await admin();
  if ("error" in access) return access.error;
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as { action?: unknown } | null;
  try {
    if (body?.action === "stop") await stopImportMailing(prisma, { importId: id, adminId: access.adminId });
    else await startImportMailing(prisma, { importId: id, adminId: access.adminId, retryFailed: body?.action === "retry" });
  } catch (error) {
    if (error instanceof ImportMailingError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
  return NextResponse.json(await getImportMailing(prisma, id));
}

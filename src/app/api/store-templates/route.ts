import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { deleteStoreTemplate, listStoreTemplates, saveStoreTemplate, StoreTemplateError } from "@/lib/store-templates";
import type { StoreTemplate } from "@/lib/store-templates-shared";

export const dynamic = "force-dynamic";

async function respond(action: (userId: string) => Promise<StoreTemplate[]>) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Войдите в аккаунт." }, { status: 401 });
  try {
    return NextResponse.json({ templates: await action(session.user.id) });
  } catch (error) {
    if (error instanceof StoreTemplateError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[store-templates] failed", error);
    return NextResponse.json({ error: "Не получилось. Попробуйте ещё раз." }, { status: 500 });
  }
}

export async function GET() {
  return respond((userId) => listStoreTemplates(prisma, userId));
}

/** { name, data } — a template with the same name is updated. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const limited = session && enforceRateLimit({ key: `store-templates:save:${session.user.id}`, limit: 60, windowMs: 60 * 60_000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { name?: unknown; data?: unknown } | null;
  return respond((userId) => saveStoreTemplate(prisma, userId, body ?? {}));
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  return respond((userId) => deleteStoreTemplate(prisma, userId, id));
}

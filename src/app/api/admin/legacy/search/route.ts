import type { PrismaClient } from "@prisma/client";
import { NextResponse } from "next/server";

import { requireAdminSession } from "@/lib/admin-api-auth";
import { searchOwners } from "@/lib/legacy/admin";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return NextResponse.json({ results: await searchOwners(prisma as unknown as PrismaClient, q) });
}

import type { PrismaClient } from "@prisma/client";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

import { resolveOwner, type ResolvedOwner } from "./service";
import { isLegacyEnabled } from "./sync";
import type { OwnerType } from "./types";

export function ownerTypeFrom(value: string | null): OwnerType {
  return value === "partner" || value === "PARTNER" ? "PARTNER" : "ARTIST";
}

/** The signed-in user's own Legacy owner. Admins may preview before launch; everyone else needs LEGACY_ENABLED. */
export async function requireLegacyOwner(ownerType: OwnerType): Promise<{ owner: ResolvedOwner; db: PrismaClient; userId: string } | { error: NextResponse }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!isLegacyEnabled() && session.user.role !== "ADMIN") return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  const db = prisma as unknown as PrismaClient;
  const owner = await resolveOwner(db, session.user.id, ownerType);
  if (!owner) return { error: NextResponse.json({ error: ownerType === "PARTNER" ? "Партнёрский аккаунт не найден" : "Not found" }, { status: 404 }) };
  return { owner, db, userId: session.user.id };
}

import { NextResponse } from "next/server";

import { ownerTypeFrom, requireLegacyOwner } from "@/lib/legacy/api-auth";
import { updatePreferences } from "@/lib/legacy/service";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  const ownerType = ownerTypeFrom(new URL(request.url).searchParams.get("owner"));
  const auth = await requireLegacyOwner(ownerType);
  if ("error" in auth) return auth.error;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  const preferences = await updatePreferences(auth.db, auth.owner, body);
  return NextResponse.json({ preferences });
}

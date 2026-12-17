import { NextResponse } from "next/server";

import { ownerTypeFrom, requireLegacyOwner } from "@/lib/legacy/api-auth";
import { getOwnerView, touchPresence } from "@/lib/legacy/service";
import { readUnseenNotifications } from "@/lib/legacy/store";

export const dynamic = "force-dynamic";

/** The owner's own Legacy: level, achievements (secret ones masked), collections, records, history. */
export async function GET(request: Request) {
  const ownerType = ownerTypeFrom(new URL(request.url).searchParams.get("owner"));
  const auth = await requireLegacyOwner(ownerType);
  if ("error" in auth) return auth.error;
  try {
    await touchPresence(auth.db, auth.owner).catch(() => undefined);
    const view = await getOwnerView(auth.db, auth.owner);
    const notifications = await readUnseenNotifications(auth.db, auth.owner.ownerType, auth.owner.ownerId);
    return NextResponse.json({ owner: auth.owner, view, notifications }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[legacy] view failed", error);
    return NextResponse.json({ error: "Не удалось загрузить карьеру. Попробуйте позже." }, { status: 503 });
  }
}

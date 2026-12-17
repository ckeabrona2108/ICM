import { NextResponse } from "next/server";

import { ownerTypeFrom, requireLegacyOwner } from "@/lib/legacy/api-auth";
import { markNotificationsSeen, readUnseenNotifications } from "@/lib/legacy/store";

export const dynamic = "force-dynamic";

/** Unseen unlock/level notifications for the unlock ceremony; POST marks them shown (never shown twice). */
export async function GET(request: Request) {
  const auth = await requireLegacyOwner(ownerTypeFrom(new URL(request.url).searchParams.get("owner")));
  if ("error" in auth) return auth.error;
  return NextResponse.json({ notifications: await readUnseenNotifications(auth.db, auth.owner.ownerType, auth.owner.ownerId) });
}

export async function POST(request: Request) {
  const auth = await requireLegacyOwner(ownerTypeFrom(new URL(request.url).searchParams.get("owner")));
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body!.ids.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/iu.test(id)).slice(0, 50) : [];
  await markNotificationsSeen(auth.db, auth.owner.ownerType, auth.owner.ownerId, ids);
  return NextResponse.json({ ok: true });
}

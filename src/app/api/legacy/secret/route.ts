import { NextResponse } from "next/server";

import { requireLegacyOwner } from "@/lib/legacy/api-auth";
import { recordEasterEgg } from "@/lib/legacy/service";
import { syncOwner } from "@/lib/legacy/sync";

export const dynamic = "force-dynamic";

/** The hidden easter egg of the career page. Recorded once per artist; the answer reveals nothing. */
export async function POST() {
  const auth = await requireLegacyOwner("ARTIST");
  if ("error" in auth) return auth.error;
  try {
    const fresh = await recordEasterEgg(auth.db, auth.owner.ownerId);
    if (fresh) await syncOwner(auth.db, "ARTIST", auth.owner.ownerId, { source: "event" });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[legacy] secret event failed", error);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}

import { NextResponse } from "next/server";

import { ownerTypeFrom, requireLegacyOwner } from "@/lib/legacy/api-auth";
import { revokePublicLink } from "@/lib/legacy/service";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: { token: string } }) {
  const auth = await requireLegacyOwner(ownerTypeFrom(new URL(request.url).searchParams.get("owner")));
  if ("error" in auth) return auth.error;
  const { token } = params;
  const revoked = await revokePublicLink(auth.db, auth.owner, token);
  return revoked ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Ссылка не найдена" }, { status: 404 });
}

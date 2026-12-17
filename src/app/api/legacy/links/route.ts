import { NextResponse } from "next/server";

import { ownerTypeFrom, requireLegacyOwner } from "@/lib/legacy/api-auth";
import { createPublicLink, listPublicLinks } from "@/lib/legacy/service";

export const dynamic = "force-dynamic";

/** Public passport links exist only when the owner creates one; each can be revoked. */
export async function GET(request: Request) {
  const auth = await requireLegacyOwner(ownerTypeFrom(new URL(request.url).searchParams.get("owner")));
  if ("error" in auth) return auth.error;
  return NextResponse.json({ links: await listPublicLinks(auth.db, auth.owner) });
}

export async function POST(request: Request) {
  const auth = await requireLegacyOwner(ownerTypeFrom(new URL(request.url).searchParams.get("owner")));
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as { fields?: unknown } | null;
  const existing = await listPublicLinks(auth.db, auth.owner);
  if (existing.length >= 5) return NextResponse.json({ error: "Не больше пяти активных ссылок. Отзовите старую." }, { status: 409 });
  const token = await createPublicLink(auth.db, auth.owner, body?.fields);
  return NextResponse.json({ token, url: `/legacy/p/${token}` });
}

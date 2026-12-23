import { NextResponse } from "next/server";

import { getAdminReleaseDownloadTarget } from "@/lib/admin-release-details";
import { requirePlatformPartner } from "@/lib/partner-platform-auth";
import { isPartnerPlatformRelease } from "@/lib/partner-platform-release";
import { prisma } from "@/lib/prisma";
import { createPresignedDownload } from "@/lib/s3";

export const dynamic = "force-dynamic";

/** Cover and audio of a release an artist sent to this partner, for his check. */
export async function GET(request: Request, context: { params: { id: string; fileId: string } }) {
  const partnerContext = await requirePlatformPartner();
  if (partnerContext instanceof Response) return partnerContext;
  const { id, fileId } = context.params;
  if (!(await isPartnerPlatformRelease(prisma, partnerContext.partner.id, id))) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
  const target = await getAdminReleaseDownloadTarget({ releaseId: id, fileId });
  if (!target) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const headers = { "Cache-Control": "private, no-store" };
  if (target.storageKey) {
    const signed = await createPresignedDownload({ key: target.storageKey, expiresIn: 600 });
    return NextResponse.redirect(new URL(signed.url, request.url), { status: 302, headers });
  }
  if (target.url) return NextResponse.redirect(new URL(target.url, request.url), { status: 302, headers });
  return NextResponse.json({ error: "File URL is unavailable" }, { status: 404 });
}

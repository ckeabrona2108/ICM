import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getAdminReleaseDownloadTarget } from "@/lib/admin-release-details";
import { PARTNER_RELEASE_MASTER_PREFIX, readPartnerReleaseMaster } from "@/lib/partner-project-release";
import { PartnerProjectStorageError, signPartnerReleaseMasterDownload } from "@/lib/partner-project-storage";
import { prisma } from "@/lib/prisma";
import { canManageReleasesSession } from "@/lib/admin-release-service";
import { createPresignedDownload } from "@/lib/s3";

export async function GET(
  request: Request,
  context: { params: { id: string; fileId: string } }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!(await canManageReleasesSession({ prisma, userId: session.user.id, role: session.user.role }))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const releaseId = context.params.id?.trim();
  const fileId = context.params.fileId?.trim();
  if (!releaseId || !fileId) {
    return NextResponse.json({ error: "Release id and file id are required" }, { status: 400 });
  }

  const target = await getAdminReleaseDownloadTarget({
    releaseId,
    fileId
  });
  if (!target) {
    return NextResponse.json({ error: "File not found for this release" }, { status: 404 });
  }

  if (target.storageKey) {
    if (target.storageKey.startsWith(`${PARTNER_RELEASE_MASTER_PREFIX}/`)) {
      const headers = { "Cache-Control": "private, no-store" };
      const master = await readPartnerReleaseMaster(target.storageKey);
      if (!master) return NextResponse.json({ error: "File not found" }, { status: 404, headers });
      try {
        const signed = await signPartnerReleaseMasterDownload(master);
        return NextResponse.redirect(signed.url, { status: 302, headers });
      } catch (error) {
        if (!(error instanceof PartnerProjectStorageError)) throw error;
        return NextResponse.json({ error: error.message }, { status: error.status, headers });
      }
    }
    const signed = await createPresignedDownload({
      key: target.storageKey,
      expiresIn: 600
    });
    return NextResponse.redirect(new URL(signed.url, request.url), { status: 302 });
  }

  if (target.url) {
    return NextResponse.redirect(new URL(target.url, request.url), { status: 302 });
  }

  return NextResponse.json({ error: "File URL is unavailable" }, { status: 404 });
}

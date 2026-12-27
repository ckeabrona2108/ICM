import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getContractDocumentDownloadAsset } from "@/lib/contract-verification";
import { prisma } from "@/lib/prisma";
import { isModerationStaff } from "@/lib/staff-role";

export async function GET(
  request: Request,
  context: { params: { id: string } }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isModerationStaff(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const verificationId = context.params.id?.trim();
  if (!verificationId) {
    return NextResponse.json({ error: "Verification id is required" }, { status: 400 });
  }

  const asset = await getContractDocumentDownloadAsset({
    prisma,
    id: verificationId,
    inline: new URL(request.url).searchParams.get("inline") === "1",
    signatureFallbackUrl: `/api/admin/verification/${encodeURIComponent(verificationId)}/signature/download?inline=1`
  });
  if (!asset) {
    return NextResponse.json({ error: "Contract not found" }, { status: 404 });
  }

  if (asset.redirectUrl) {
    return NextResponse.redirect(new URL(asset.redirectUrl, request.url), { status: 302 });
  }

  const inline = new URL(request.url).searchParams.get("inline") === "1";
  const body = asset.body ? new Uint8Array(asset.body) : null;
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": asset.contentType,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${asset.fileName}"`,
      "Cache-Control": "private, no-store"
    }
  });
}

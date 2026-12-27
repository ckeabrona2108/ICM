import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { streamStoredObject } from "@/lib/s3";
import { SUPPORT_IMAGE_CONTENT_TYPE, parseSupportImageKey } from "@/lib/support-attachments";
import { isModerationStaff } from "@/lib/staff-role";

export const dynamic = "force-dynamic";

/** A support screenshot, shown only to the artist who sent it and to admins. */
export async function GET(_request: Request, context: { params: { userId: string; file: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const key = `support/${context.params.userId}/${context.params.file}`;
  const parsed = parseSupportImageKey(key);
  if (!parsed) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!isModerationStaff(session.user.role) && session.user.id !== parsed.userId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const stored = await streamStoredObject({ key }).catch(() => null);
  if (!stored) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const headers = new Headers({
    "Content-Type": SUPPORT_IMAGE_CONTENT_TYPE[parsed.extension] ?? "application/octet-stream",
    "Cache-Control": "private, max-age=86400, immutable",
    "X-Content-Type-Options": "nosniff"
  });
  if (stored.contentLength != null) headers.set("Content-Length", String(stored.contentLength));
  return new NextResponse(stored.body, { status: 200, headers });
}

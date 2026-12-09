import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { canManageUsers } from "@/lib/admin-user-service";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * A few old avatars are stored in the database as base64 data URLs (up to 2.5 MB). The admin pages
 * link here instead of putting them inline, so the user list and card stay light.
 */
export async function GET(_request: Request, context: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageUsers(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const user = await prisma.user.findUnique({ where: { id: context.params.id }, select: { avatar: true } });
  const match = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/iu.exec(user?.avatar?.trim() ?? "");
  if (!match) return new NextResponse(null, { status: 404 });

  return new NextResponse(Buffer.from(match[2], "base64"), {
    status: 200,
    headers: {
      "content-type": match[1].toLowerCase(),
      "cache-control": "private, max-age=3600"
    }
  });
}

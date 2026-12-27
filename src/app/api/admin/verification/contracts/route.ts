import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { listContractSignaturesForAdmin } from "@/lib/contract-verification";
import { prisma } from "@/lib/prisma";
import { isModerationStaff } from "@/lib/staff-role";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isModerationStaff(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const items = await listContractSignaturesForAdmin({ prisma });
  return NextResponse.json({ items });
}


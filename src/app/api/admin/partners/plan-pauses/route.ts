import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { createAdminLog } from "@/lib/admin-log-service";
import { authOptions } from "@/lib/auth";
import { readPartnerPlanPauses, writePartnerPlanPauses } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (session.user.role !== "ADMIN") return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { session };
}

/** Months the partners' monthly minimum does not count (holidays). */
export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  return NextResponse.json({ months: await readPartnerPlanPauses(prisma) });
}

/** { months: ["2026-12", "2027-01"] } replaces the list. */
export async function PUT(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const before = await readPartnerPlanPauses(prisma);
  const months = await writePartnerPlanPauses(prisma, { months: body?.months, adminId: auth.session.user.id });
  await createAdminLog(prisma, {
    adminId: auth.session.user.id,
    action: "partner_plan_pauses_update",
    targetType: "platform_settings",
    targetId: "partner_plan_pauses",
    oldValue: before,
    newValue: months
  }).catch((error) => console.error("[admin/partners/plan-pauses] log failed", error));
  return NextResponse.json({ months });
}

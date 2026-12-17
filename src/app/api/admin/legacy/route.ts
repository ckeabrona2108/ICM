import type { PrismaClient } from "@prisma/client";
import { NextResponse } from "next/server";

import { requireAdminSession } from "@/lib/admin-api-auth";
import { readAdminCatalog, readAudit } from "@/lib/legacy/admin";
import { MODULE_STATUS } from "@/lib/legacy/modules";
import { prisma } from "@/lib/prisma";
import { isLegacyEnabled } from "@/lib/legacy/sync";

export const dynamic = "force-dynamic";

/** Legacy Management: catalog with holders, rewards settings, module status and the audit log. */
export async function GET() {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const db = prisma as unknown as PrismaClient;
  try {
    const [catalog, audit] = await Promise.all([readAdminCatalog(db), readAudit(db)]);
    return NextResponse.json({ enabled: isLegacyEnabled(), modules: MODULE_STATUS, ...catalog, audit });
  } catch (error) {
    console.error("[legacy-admin] catalog failed", error);
    return NextResponse.json({ error: "Таблицы Legacy недоступны. Примените миграцию 20261215120000_legacy_core." }, { status: 503 });
  }
}

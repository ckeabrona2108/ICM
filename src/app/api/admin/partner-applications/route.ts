import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminSession } from "@/lib/admin-api-auth";
import { APPLICATION_STATUSES, ApplicationError, listPartnerApplications, updatePartnerApplication } from "@/lib/partner-guest-applications";

export async function GET() {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  return NextResponse.json({ applications: await listPartnerApplications() }, { headers: { "Cache-Control": "no-store" } });
}

const patchSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(APPLICATION_STATUSES).optional(),
  note: z.string().max(1000).nullable().optional()
});

export async function PATCH(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Неверные данные." }, { status: 400 });
  try {
    const application = await updatePartnerApplication(parsed.data.id, parsed.data, auth.session.user.id);
    return NextResponse.json({ application });
  } catch (error) {
    if (error instanceof ApplicationError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}

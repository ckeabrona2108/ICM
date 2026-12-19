import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminSession } from "@/lib/admin-api-auth";
import { deliverBeatSale, listBeatSales, resolveBeatComplaint } from "@/lib/beat-store";
import { ShowcaseError } from "@/lib/partner-showcase";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  return NextResponse.json({ sales: await listBeatSales() }, { headers: { "Cache-Control": "no-store" } });
}

const schema = z.object({ requestId: z.string().uuid(), action: z.enum(["deliver", "resolve"]) });

/** After a complaint: deliver the files instead of the silent partner, or close the complaint. */
export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Неверные данные." }, { status: 400 });
  try {
    if (parsed.data.action === "resolve") {
      await resolveBeatComplaint(parsed.data.requestId);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json(await deliverBeatSale(parsed.data.requestId, { adminId: auth.session.user.id }));
  } catch (error) {
    if (error instanceof ShowcaseError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[admin/beat-sales] action failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Не удалось выполнить действие." }, { status: 500 });
  }
}

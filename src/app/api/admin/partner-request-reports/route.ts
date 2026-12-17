import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminSession } from "@/lib/admin-api-auth";
import { listPartnerRequestReports, resolvePartnerRequestReport } from "@/lib/partner-requests";
import { ShowcaseError } from "@/lib/partner-showcase";

export const dynamic = "force-dynamic";

const uuid = z.string().uuid();
const decisionSchema = z.object({
  id: uuid,
  resolution: z.enum(["spam", "legitimate"]),
  reason: z.string().trim().min(1).max(1000)
}).strict();

function isEnabled() {
  return process.env.PARTNERS_V2_ENABLED === "true" && process.env.PARTNER_REQUESTS_ENABLED === "true";
}

function failure(error: unknown) {
  if (error instanceof ShowcaseError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[admin/partner-request-reports] action failed", error instanceof Error ? error.name : "UnknownError");
  return NextResponse.json({ error: "Не удалось выполнить операцию. Попробуйте ещё раз." }, { status: 500 });
}

export async function GET(request: Request) {
  if (!isEnabled()) return NextResponse.json({ error: "Раздел недоступен." }, { status: 404 });
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;

  const params = new URL(request.url).searchParams;
  const cursor = uuid.optional().safeParse(params.get("cursor") ?? undefined);
  if (!cursor.success || params.getAll("cursor").length > 1) {
    return NextResponse.json({ error: "Некорректная страница списка." }, { status: 400 });
  }

  try {
    return NextResponse.json(await listPartnerRequestReports(cursor.data), {
      headers: { "Cache-Control": "private, no-store" }
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  if (!isEnabled()) return NextResponse.json({ error: "Раздел недоступен." }, { status: 404 });
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;

  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Ожидается запрос в формате JSON." }, { status: 415 });
  }
  const body = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ error: "Укажите решение и причину до 1 000 символов." }, { status: 400 });
  }

  try {
    const { id, resolution, reason } = body.data;
    await resolvePartnerRequestReport(id, auth.session.user.id, resolution, reason);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return failure(error);
  }
}

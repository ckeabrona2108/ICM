import { NextResponse } from "next/server";
import { partnerSiteLabel } from "@/lib/partner-site";
import { z } from "zod";

import { requireAdminSession } from "@/lib/admin-api-auth";
import { sendPartnerNotification } from "@/lib/partner-notifications";
import { listShowcaseReviews, moderateShowcase, ShowcaseError } from "@/lib/partner-showcase";

export const dynamic = "force-dynamic";

const uuid = z.string().uuid();
const reviewSchema = z.object({
  partnerId: uuid,
  revision: z.number().int().positive(),
  action: z.enum(["approve", "request_changes", "reject", "suspend", "hide_service", "restore_service"]),
  reason: z.string().trim().max(1000).default(""),
  serviceId: uuid.optional()
}).strict().superRefine(({ action, reason, serviceId }, context) => {
  if (action !== "approve" && !reason) {
    context.addIssue({ code: "custom", path: ["reason"], message: "Укажите причину решения." });
  }
  const isServiceAction = action === "hide_service" || action === "restore_service";
  if (isServiceAction !== Boolean(serviceId)) {
    context.addIssue({ code: "custom", path: ["serviceId"], message: "Проверьте выбранную услугу." });
  }
});

function failure(error: unknown) {
  if (error instanceof ShowcaseError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[admin/partner-showcases] operation failed", error instanceof Error ? error.name : "UnknownError");
  return NextResponse.json({ error: "Не удалось выполнить операцию. Попробуйте ещё раз." }, { status: 500 });
}

export async function GET(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") {
    return NextResponse.json({ error: "Раздел недоступен." }, { status: 404 });
  }
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;

  const query = new URL(request.url).searchParams;
  const cursor = uuid.optional().safeParse(query.get("cursor") ?? undefined);
  if (!cursor.success || query.getAll("cursor").length > 1) {
    return NextResponse.json({ error: "Некорректная страница списка." }, { status: 400 });
  }

  try {
    return NextResponse.json(await listShowcaseReviews(cursor.data), {
      headers: { "Cache-Control": "private, no-store" }
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") {
    return NextResponse.json({ error: "Раздел недоступен." }, { status: 404 });
  }
  const auth = await requireAdminSession();
  if ("error" in auth) return auth.error;

  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Ожидается запрос в формате JSON." }, { status: 415 });
  }
  const body = reviewSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    const reason = body.error.issues.find((issue) => issue.code === "custom" && issue.path[0] === "reason");
    return NextResponse.json({ error: reason?.message ?? "Некорректные данные решения." }, { status: 400 });
  }

  try {
    const result = await moderateShowcase({ ...body.data, adminId: auth.session.user.id });
    const decisions = {
      approve: "Витрина прошла проверку. Опубликуйте её в кабинете.",
      reject: "Решение по витрине доступно в кабинете.",
      request_changes: "Проверьте замечания к вашей витрине.",
      suspend: "Публикация витрины приостановлена."
    };
    const { action } = body.data;
    const moved = result?.movedTo ? ` Ваш новый адрес: ${partnerSiteLabel(result.movedTo)}. Входите в кабинет уже по нему.` : "";
    const message = action === "hide_service" || action === "restore_service" ? null : decisions[action] + moved;
    if (result && message && process.env.PARTNER_REQUESTS_ENABLED === "true") {
      await sendPartnerNotification({
        id: result.eventId, userId: result.userId, kind: "partner_showcase_review", message,
        title: "Проверка партнёрской витрины", href: "/dashboard/partner/showcase"
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

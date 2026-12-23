import { NextResponse } from "next/server";

import { PartnerPlatformError } from "@/lib/partner-platform";
import { requirePlatformPartner } from "@/lib/partner-platform-auth";
import { deliverPartnerWebhook, readWebhookLog, removePartnerWebhook, resendWebhookDelivery, setPartnerWebhook } from "@/lib/partner-platform-webhooks";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** { url }: the partner's webhook address; a new secret comes back once. */
export async function PUT(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  try {
    const result = await setPartnerWebhook(prisma, { partnerId: context.partner.id, userId: context.userId, url: body?.url });
    return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[partner-webhook] save failed", { partnerId: context.partner.id, error });
    return NextResponse.json({ error: "Не удалось сохранить." }, { status: 500 });
  }
}

export async function DELETE() {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  await removePartnerWebhook(prisma, { partnerId: context.partner.id, userId: context.userId });
  return NextResponse.json({ ok: true });
}

/** The delivery log: last 30 events, without bodies of other partners obviously. */
export async function GET() {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const items = await readWebhookLog(prisma, context.partner.id);
  return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
}

/** «Отправить тест»: one signed test event; { resend: id } sends a logged event again. Answers with what the site returned. */
export async function POST(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const body = (await request.json().catch(() => null)) as { resend?: unknown } | null;
  if (typeof body?.resend === "string") {
    const limitedResend = enforceRateLimit({ key: `partner-webhook:resend:${context.partner.id}`, limit: 30, windowMs: 10 * 60 * 1000 });
    if (limitedResend) return limitedResend;
    try {
      const status = await resendWebhookDelivery(prisma, { partnerId: context.partner.id, deliveryId: body.resend });
      return NextResponse.json({ ok: status >= 200 && status < 300, status });
    } catch (error) {
      if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
      throw error;
    }
  }
  const limited = enforceRateLimit({ key: `partner-webhook:test:${context.partner.id}`, limit: 10, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const status = await deliverPartnerWebhook(prisma, { partnerId: context.partner.id, event: "test", data: { message: "Проверка вебхука ICECREAMMUSIC" } });
  if (status === null) return NextResponse.json({ error: "Сначала укажите адрес вебхука." }, { status: 400 });
  return NextResponse.json({ ok: status >= 200 && status < 300, status });
}

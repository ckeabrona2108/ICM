import { NextResponse } from "next/server";

import { readPartnerPlatformSettings } from "@/lib/partner-platform";
import { cashierKeys, confirmArtistReleasePayment } from "@/lib/partner-platform-cashier";
import { robokassaResultSignature, verifyTbankNotification } from "@/lib/partner-platform-cashier-providers";
import { notifyPartnerPlatformReviewSafe } from "@/lib/partner-platform-notify";
import { deliverPartnerWebhookSafe } from "@/lib/partner-platform-webhooks";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Notifications of a partner's own cashier: ЮKassa (JSON), Т-Касса (JSON with a token) or
 * Robokassa (Result URL form). The body only names the payment: it is checked with the partner's
 * cashier before anything changes, so a forged call does nothing.
 */
export async function POST(request: Request, { params }: { params: { partnerId: string } }) {
  const partnerId = params.partnerId;
  if (!/^[0-9a-f-]{36}$/iu.test(partnerId)) return NextResponse.json({ ok: false }, { status: 404 });
  const settings = await readPartnerPlatformSettings(prisma, partnerId).catch(() => null);
  const cashier = settings?.cashier;
  if (!cashier || cashier.provider === "manual") return NextResponse.json({ ok: true });

  const contentType = request.headers.get("content-type") ?? "";
  let providerPaymentId = "";
  let ref: string | null = null;
  let answer: () => Response = () => NextResponse.json({ ok: true });

  if (cashier.provider === "robokassa") {
    const form = contentType.includes("json")
      ? new URLSearchParams(Object.entries(((await request.json().catch(() => ({}))) as Record<string, string>) ?? {}))
      : new URLSearchParams(await request.text());
    const invId = form.get("InvId") ?? "";
    const outSum = form.get("OutSum") ?? "";
    const shp: Record<string, string> = {};
    for (const [key, value] of form.entries()) if (key.startsWith("Shp_")) shp[key] = value;
    const keys = cashierKeys(partnerId, cashier);
    const expected = robokassaResultSignature({ outSum, invId, password2: keys.secret2 ?? "", shp });
    if (!invId || (form.get("SignatureValue") ?? "").toLowerCase() !== expected) return new Response("bad sign", { status: 400 });
    providerPaymentId = invId;
    ref = shp.Shp_ref ?? null;
    answer = () => new Response(`OK${invId}`, { headers: { "Content-Type": "text/plain" } });
  } else if (cashier.provider === "tbank") {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || !verifyTbankNotification(body, cashierKeys(partnerId, cashier).secret)) return new Response("bad token", { status: 400 });
    // Т-Касса wants a plain OK, or it repeats the notification.
    answer = () => new Response("OK", { headers: { "Content-Type": "text/plain" } });
    if (body.Status !== "CONFIRMED") return answer();
    providerPaymentId = String(body.PaymentId ?? "");
    ref = typeof body.OrderId === "string" ? body.OrderId : null;
  } else {
    const body = (await request.json().catch(() => null)) as { event?: unknown; object?: { id?: unknown } } | null;
    if (body?.event !== "payment.succeeded" || typeof body.object?.id !== "string") return answer();
    providerPaymentId = body.object.id;
  }
  if (!providerPaymentId) return answer();

  try {
    const result = await confirmArtistReleasePayment(prisma, { partnerId, providerPaymentId, ref });
    if (result.outcome === "applied" && result.releaseId) {
      await notifyPartnerPlatformReviewSafe({ partnerId, releaseId: result.releaseId, title: result.title ?? "Релиз", paid: true });
      await deliverPartnerWebhookSafe(prisma, { partnerId, event: "release.paid", data: { releaseId: result.releaseId, title: result.title } });
    }
    return answer();
  } catch (error) {
    console.error("[partner-platform] cashier notification failed", { partnerId, provider: cashier.provider, error });
    // Every cashier repeats a failed notification.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

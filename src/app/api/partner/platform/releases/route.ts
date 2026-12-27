import { NextResponse } from "next/server";

import { deliverPartnerWebhookSafe } from "@/lib/partner-platform-webhooks";
import { requirePlatformPartner } from "@/lib/partner-platform-auth";
import { confirmManualReleasePayment } from "@/lib/partner-platform-cashier";
import { PartnerPlatformError } from "@/lib/partner-platform";
import { notifyPlatformArtistSafe } from "@/lib/partner-platform-notify";
import {
  PartnerPlatformReleaseError,
  returnPartnerPlatformRelease,
  sendPartnerPlatformRelease
} from "@/lib/partner-platform-release";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { listNewArtists } from "@/lib/release-new-artists";
import { notifyReleaseSubmitted } from "@/lib/release-submitted-notice";

export const dynamic = "force-dynamic";

/** { releaseId, action: "send" | "return" | "confirm_paid", reason? }: the partner's decision on an artist's release. */
export async function POST(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const { partner, access, lifetime } = context;
  const limited = enforceRateLimit({ key: `partner-platform:releases:${partner.id}`, limit: 60, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { releaseId?: unknown; action?: unknown; reason?: unknown } | null;
  const releaseId = typeof body?.releaseId === "string" ? body.releaseId : "";
  if (!/^[0-9a-f-]{36}$/iu.test(releaseId)) return NextResponse.json({ error: "Релиз не найден." }, { status: 404 });
  try {
    if (body?.action === "send") {
      if (!access.canDeliver) {
        const text = access.state === "trial"
          ? "Пробная неделя: всё настраивается и проверяется, а выпуск на площадки — после оплаты тарифа в разделе «API и White Label». Релиз подождёт."
          : "Доступ не оплачен: новые релизы отправить нельзя. Продлите тариф в разделе «API и White Label».";
        return NextResponse.json({ error: text }, { status: 403 });
      }
      const sent = await sendPartnerPlatformRelease(prisma, { partner, releaseId, lifetime });
      await notifyReleaseSubmitted({ releaseId, releaseTitle: sent.title, artistName: partner.brandName, newArtists: await listNewArtists(prisma, releaseId) }).catch((error) => {
        console.error("[partner-platform] admin notice failed", { releaseId, error });
      });
      await notifyPlatformArtistSafe({ userId: sent.artistUserId, releaseId, title: sent.title, event: "sent" });
      await deliverPartnerWebhookSafe(prisma, { partnerId: partner.id, event: "release.sent", data: { releaseId, title: sent.title, artistId: sent.artistUserId } });
      return NextResponse.json({ ok: true });
    }
    if (body?.action === "confirm_paid") {
      const paid = await confirmManualReleasePayment(prisma, { partnerId: partner.id, releaseId });
      await notifyPlatformArtistSafe({ userId: paid.artistUserId, releaseId, title: paid.title, event: "paid" });
      return NextResponse.json({ ok: true });
    }
    if (body?.action === "return") {
      const returned = await returnPartnerPlatformRelease(prisma, { partner, releaseId, reason: body.reason });
      await notifyPlatformArtistSafe({ userId: returned.artistUserId, releaseId, title: returned.title, event: "returned", reason: returned.reason });
      await deliverPartnerWebhookSafe(prisma, {
        partnerId: partner.id,
        event: "release.returned",
        data: { releaseId, title: returned.title, artistId: returned.artistUserId, reason: returned.reason }
      });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Неизвестное действие." }, { status: 400 });
  } catch (error) {
    if (error instanceof PartnerPlatformReleaseError || error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[partner-platform] release decision failed", { partnerId: partner.id, releaseId, error });
    return NextResponse.json({ error: "Не удалось сохранить решение. Попробуйте ещё раз." }, { status: 500 });
  }
}

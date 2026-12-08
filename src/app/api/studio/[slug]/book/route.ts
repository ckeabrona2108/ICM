import { NextResponse } from "next/server";

import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import { getActivePartnerBySlug } from "@/lib/partner-account";
import {
  bookStudioSlot,
  formatRubles,
  formatSlotLabel,
  PartnerStudioError,
  readStudioSettings,
  studioSlotPrice
} from "@/lib/partner-studio";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// A few bookings per address in ten minutes: enough for a person, too few for a bot to fill the calendar.
const WINDOW_MS = 10 * 60 * 1000;
const LIMIT = 4;
const recent = new Map<string, number[]>();

function allow(ip: string): boolean {
  const now = Date.now();
  const hits = (recent.get(ip) ?? []).filter((time) => now - time < WINDOW_MS);
  if (hits.length >= LIMIT) {
    recent.set(ip, hits);
    return false;
  }
  hits.push(now);
  recent.set(ip, hits);
  if (recent.size > 5000) recent.clear();
  return true;
}

/** A visitor books a free slot of a partner's studio; the partner is notified everywhere. */
export async function POST(request: Request, { params }: { params: { slug: string } }) {
  const partner = await getActivePartnerBySlug(prisma, params.slug);
  if (!partner) return NextResponse.json({ error: "Студия не найдена." }, { status: 404 });
  const settings = await readStudioSettings(prisma, partner.id);
  if (!settings.enabled) return NextResponse.json({ error: "Запись в эту студию сейчас закрыта." }, { status: 403 });

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  if (!allow(ip)) return NextResponse.json({ error: "Слишком много записей подряд. Попробуйте позже." }, { status: 429 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  // Hidden field people never fill in.
  if (body?.website) return NextResponse.json({ ok: true });
  try {
    const slot = await bookStudioSlot(prisma, {
      partnerId: partner.id,
      offeredServices: settings.services.map((service) => service.title),
      input: {
        slotId: body?.slotId,
        artist: body?.artist,
        name: body?.name,
        channel: body?.channel,
        contact: body?.contact,
        contacts: body?.contacts,
        comment: body?.comment,
        services: body?.services
      }
    });
    const when = formatSlotLabel(slot);
    const minutes = (new Date(slot.endsAt).getTime() - new Date(slot.startsAt).getTime()) / 60_000;
    const price = studioSlotPrice(settings, minutes);
    const who = slot.artistName ? `${slot.artistName} (${slot.clientName})` : slot.clientName;
    const details = [
      `Связь: ${slot.clientContact}.`,
      slot.services.length > 0 ? `Услуги: ${slot.services.join(", ")}.` : "",
      price ? `Сумма: ${formatRubles(price.total)}.` : "",
      slot.clientComment ? `Комментарий: ${slot.clientComment}` : ""
    ].filter(Boolean);
    await deliverUserNotificationSafely(prisma, {
      id: `studio-booking-${slot.id}-${slot.bookedAt ?? ""}`,
      userId: partner.userId,
      kind: "partner_studio_booking",
      title: "Новая запись на студию",
      message: `${who} записался на ${when}. ${details.join(" ")}`,
      href: "/dashboard/studio?tab=bookings",
      sendTelegram: true,
      sendVk: true,
      sourceType: "partner_studio_slot",
      sourceId: slot.id
    });
    return NextResponse.json({ ok: true, when });
  } catch (error) {
    if (error instanceof PartnerStudioError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[studio/book] failed", error);
    return NextResponse.json({ error: "Не удалось записаться. Попробуйте ещё раз." }, { status: 500 });
  }
}

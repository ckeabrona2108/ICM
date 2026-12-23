import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { getActivePartnerById, partnerHostFor } from "@/lib/partner-account";
import { unsealPartnerSecret } from "@/lib/partner-platform";
import { labelBaseUrlFor } from "@/lib/partner-platform-mail";
import { handleLabelBotUpdate, labelBotWebhookSecret, readLabelBot } from "@/lib/partner-platform-telegram";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Webhook of a label's own bot: /start <code> links an artist, /stop unlinks. Always 200 for Telegram. */
export async function POST(request: Request, { params }: { params: { partnerId: string } }) {
  if (!/^[0-9a-f-]{36}$/iu.test(params.partnerId)) return new NextResponse("not found", { status: 404 });
  const state = await readLabelBot(prisma, params.partnerId).catch(() => null);
  if (!state) return new NextResponse("not found", { status: 404 });
  let token: string;
  try {
    token = unsealPartnerSecret(params.partnerId, state.tokenSealed);
  } catch {
    return new NextResponse("not configured", { status: 503 });
  }
  if (!same(request.headers.get("x-telegram-bot-api-secret-token") ?? "", labelBotWebhookSecret(params.partnerId, token))) return new NextResponse("forbidden", { status: 403 });
  const partner = await getActivePartnerById(prisma, params.partnerId).catch(() => null);
  if (!partner) return NextResponse.json({});
  const update = await request.json().catch(() => null);
  if (!update || typeof update !== "object") return NextResponse.json({});
  try {
    const reply = await handleLabelBotUpdate(prisma, {
      partnerId: partner.id,
      ownerUserId: partner.userId,
      brandName: partner.brandName,
      cabinetUrl: `${(await labelBaseUrlFor(partner.id)) ?? `https://${partnerHostFor(partner.slug)}`}/dashboard/label`,
      update
    });
    return NextResponse.json(reply ?? {});
  } catch (error) {
    console.error("[label-bot] update failed", { partnerId: params.partnerId, error });
    return NextResponse.json({});
  }
}

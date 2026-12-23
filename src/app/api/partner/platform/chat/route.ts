import { NextResponse } from "next/server";

import { getPartnerPlatformMember, PartnerPlatformError } from "@/lib/partner-platform";
import { requirePlatformPartner } from "@/lib/partner-platform-auth";
import { markChatRead, readChatIndex, readChatThread, sendChatMessage } from "@/lib/partner-platform-chat";
import { notifyChatMessageSafe } from "@/lib/partner-platform-split-notify";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

async function isOurArtist(partnerId: string, artistUserId: unknown): Promise<boolean> {
  if (typeof artistUserId !== "string" || !/^[0-9a-f-]{36}$/iu.test(artistUserId)) return false;
  const found = await getPartnerPlatformMember(prisma, artistUserId).catch(() => null);
  return found?.partnerId === partnerId;
}

/** ?artist=<id>: that thread (opening reads it); without it the list of threads. */
export async function GET(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const artist = new URL(request.url).searchParams.get("artist");
  if (!artist) return NextResponse.json({ threads: await readChatIndex(prisma, context.partner.id) }, { headers: { "Cache-Control": "no-store" } });
  if (!(await isOurArtist(context.partner.id, artist))) return NextResponse.json({ error: "Артист не найден." }, { status: 404 });
  const messages = await readChatThread(prisma, context.partner.id, artist);
  await markChatRead(prisma, { partnerId: context.partner.id, artistUserId: artist, side: "label", actorId: context.userId });
  return NextResponse.json({ messages }, { headers: { "Cache-Control": "no-store" } });
}

/** { artistUserId, text }: the label writes to one of its artists. */
export async function POST(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const limited = enforceRateLimit({ key: `partner-chat:${context.partner.id}`, limit: 120, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { artistUserId?: unknown; text?: unknown } | null;
  if (!(await isOurArtist(context.partner.id, body?.artistUserId))) return NextResponse.json({ error: "Артист не найден." }, { status: 404 });
  const artistUserId = body!.artistUserId as string;
  try {
    const sent = await sendChatMessage(prisma, { partnerId: context.partner.id, artistUserId, from: "label", actorId: context.userId, text: body?.text });
    if (sent.notify) await notifyChatMessageSafe(prisma, { partnerId: context.partner.id, artistUserId, to: "artist", text: sent.message.text });
    return NextResponse.json({ ok: true, message: sent.message });
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

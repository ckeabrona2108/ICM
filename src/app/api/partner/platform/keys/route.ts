import { NextResponse } from "next/server";

import { createPartnerApiKey, PartnerApiKeyError, revokePartnerApiKey } from "@/lib/partner-api-keys";
import { requirePlatformPartner } from "@/lib/partner-platform-auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** { name, mode }: a new API key. The whole key comes back only in this answer. */
export async function POST(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const limited = enforceRateLimit({ key: `partner-platform:keys:${context.partner.id}`, limit: 10, windowMs: 60 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as { name?: unknown; mode?: unknown } | null;
  try {
    const created = await createPartnerApiKey(prisma, { partnerId: context.partner.id, name: body?.name, mode: body?.mode });
    return NextResponse.json({ ok: true, item: created.item, key: created.key }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PartnerApiKeyError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[partner-api-keys] create failed", { partnerId: context.partner.id, error });
    return NextResponse.json({ error: "Не удалось создать ключ." }, { status: 500 });
  }
}

/** ?id=…: revoke a key; the partner's site stops getting answers with it at once. */
export async function DELETE(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const keyId = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/iu.test(keyId)) return NextResponse.json({ error: "Ключ не найден." }, { status: 404 });
  const revoked = await revokePartnerApiKey(prisma, { partnerId: context.partner.id, keyId });
  return revoked ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Ключ не найден или уже отозван." }, { status: 404 });
}

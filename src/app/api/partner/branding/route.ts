import { NextResponse } from "next/server";

import { uploadPartnerLogo } from "@/lib/admin-release-cover-upload";
import { requirePartner } from "@/lib/partner-studio-auth";
import { updatePartnerLogo, writePartnerLinks } from "@/lib/partner-short-links";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** The label uploads its own logo (multipart "file"): shown in the cabinet and on its smart links. */
export async function POST(request: Request) {
  const auth = await requirePartner();
  if ("error" in auth) return auth.error;
  const limited = enforceRateLimit({ key: `partner:logo:${auth.userId}`, limit: 20, windowMs: 60 * 60_000 });
  if (limited) return limited;
  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Выберите файл." }, { status: 400 });
  try {
    const { url } = await uploadPartnerLogo(file, "logo");
    await updatePartnerLogo(prisma, auth.partner.id, url);
    return NextResponse.json({ ok: true, logoUrl: url });
  } catch (error) {
    console.error("[partner/branding] logo upload failed", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось загрузить логотип." }, { status: 400 });
  }
}

/** { links: { site, telegram, vk, youtube, tiktok }, removeLogo?: true }. */
export async function PATCH(request: Request) {
  const auth = await requirePartner();
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as { links?: unknown; removeLogo?: unknown } | null;
  if (!body) return NextResponse.json({ error: "Пустой запрос." }, { status: 400 });
  if (body.removeLogo === true) await updatePartnerLogo(prisma, auth.partner.id, null);
  const links = body.links === undefined ? undefined : await writePartnerLinks(prisma, { partnerId: auth.partner.id, userId: auth.userId, links: body.links });
  return NextResponse.json({ ok: true, links });
}

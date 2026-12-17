import { NextResponse } from "next/server";

import { uploadPartnerLogo } from "@/lib/admin-release-cover-upload";
import { requireStudioPartner } from "@/lib/partner-studio-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Uploads a studio background photo and returns its URL; the settings form saves it. */
export async function POST(request: Request) {
  const auth = await requireStudioPartner();
  if ("error" in auth) return auth.error;
  const limited = enforceRateLimit({ key: `partner:studio-cover:${auth.userId}`, limit: 20, windowMs: 60 * 60_000 });
  if (limited) return limited;

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Выберите файл." }, { status: 400 });
  try {
    const { url } = await uploadPartnerLogo(file, "studio");
    return NextResponse.json({ ok: true, url });
  } catch (error) {
    console.error("[partner/studio/cover] upload failed", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось загрузить фон." }, { status: 400 });
  }
}

import { NextResponse } from "next/server";

import { readShowcasePhotoUpload, saveShowcasePhoto } from "@/lib/partner-showcase-photo-storage";
import { requirePartner } from "@/lib/partner-studio-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Загрузка фото доступна партнёрам.");
  if ("error" in auth) return auth.error;
  const limit = enforceRateLimit({ key: `partner-showcase:media:${auth.partner.id}`, limit: 48, windowMs: 60 * 60_000 });
  if (limit) return limit;
  const image = await readShowcasePhotoUpload(request);
  if ("error" in image) return NextResponse.json({ error: image.error }, { status: image.status });
  try {
    return NextResponse.json({ url: await saveShowcasePhoto(auth.partner.id, image) });
  } catch (error) {
    console.error("[partner-showcase-photo] Storage upload failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Не удалось сохранить фото. Попробуйте ещё раз." }, { status: 503 });
  }
}

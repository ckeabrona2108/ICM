import { NextResponse } from "next/server";

import { requirePlatformPartner } from "@/lib/partner-platform-auth";
import { readPlatformMediaUpload, savePlatformMedia } from "@/lib/partner-platform-media";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** The partner uploads a background picture, a background video or his contract PDF; ?receipt=1 — a private expense receipt. */
export async function POST(request: Request) {
  const auth = await requirePlatformPartner();
  if (auth instanceof Response) return auth;
  const limit = enforceRateLimit({ key: `partner-platform:media:${auth.partner.id}`, limit: 40, windowMs: 60 * 60_000 });
  if (limit) return limit;
  const file = await readPlatformMediaUpload(request);
  if ("error" in file) return NextResponse.json({ error: file.error }, { status: file.status });
  const receipt = new URL(request.url).searchParams.get("receipt") === "1";
  if (receipt && file.kind === "video") return NextResponse.json({ error: "Чек — это картинка или PDF." }, { status: 400 });
  try {
    return NextResponse.json({ url: await savePlatformMedia(auth.partner.id, file, { private: receipt }), kind: file.kind });
  } catch (error) {
    console.error("[partner-platform-media] upload failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Не удалось сохранить файл. Попробуйте ещё раз." }, { status: 503 });
  }
}

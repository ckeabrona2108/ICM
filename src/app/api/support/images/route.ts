import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { SUPPORT_IMAGE_LIMITS, supportImageUrl } from "@/lib/support-attachments";
import { storeSupportImage } from "@/lib/support-image-storage";

export const dynamic = "force-dynamic";

/** A screenshot for a support message: the browser has already shrunk it; returns the key to put in the body. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = enforceRateLimit({ key: `support:image:${session.user.id}`, limit: 40, windowMs: 60 * 60_000 });
  if (limited) return limited;

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > SUPPORT_IMAGE_LIMITS.maxBytes + 64 * 1024) {
    return NextResponse.json({ error: "Картинка больше 3 МБ." }, { status: 413 });
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob)) return NextResponse.json({ error: "Не нашли картинку в запросе." }, { status: 400 });

  try {
    const stored = await storeSupportImage(session.user.id, new Uint8Array(await file.arrayBuffer()), file.type);
    if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: 400 });
    return NextResponse.json({ key: stored.key, url: supportImageUrl(stored.key) });
  } catch (error) {
    console.error("[support] image upload failed", error);
    return NextResponse.json({ error: "Не получилось загрузить картинку. Попробуйте ещё раз." }, { status: 503 });
  }
}

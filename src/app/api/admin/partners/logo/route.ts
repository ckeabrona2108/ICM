import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { uploadPartnerLogo } from "@/lib/admin-release-cover-upload";
import { authOptions } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Uploads a partner logo (or, with kind=cover, a cabinet background) from the admin's computer and returns its URL for the partner form. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Выберите файл." }, { status: 400 });
  const kind = formData?.get("kind") === "cover" ? "cover" : "logo";
  try {
    const { url } = await uploadPartnerLogo(file, kind);
    return NextResponse.json({ ok: true, url });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось загрузить логотип.";
    console.error("[admin/partners/logo] upload failed", error);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

import { NextResponse } from "next/server";

import { uploadPartnerLogo } from "@/lib/admin-release-cover-upload";
import {
  mergePartnerArtists,
  partnerArtistShareUrl,
  PartnerArtistError,
  revokePartnerArtistShare,
  sharePartnerArtist,
  unmergePartnerArtist,
  updatePartnerArtistProfile
} from "@/lib/partner-artists";
import { requirePartner } from "@/lib/partner-studio-auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const text = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 200) : "");

/**
 * The label tidies its artists. Multipart with "file": uploads an artist photo and returns its URL.
 * JSON { action, ... }: merge { from, into } · unmerge { key } · profile { key, name?, photoUrl? } ·
 * share { key } → url · revoke { key }.
 */
export async function POST(request: Request) {
  const auth = await requirePartner();
  if ("error" in auth) return auth.error;
  const limited = enforceRateLimit({ key: `partner:artists:${auth.userId}`, limit: 120, windowMs: 60 * 60_000 });
  if (limited) return limited;

  if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const formData = await request.formData().catch(() => null);
    const file = formData?.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Выберите файл." }, { status: 400 });
    try {
      const { url } = await uploadPartnerLogo(file, "logo");
      return NextResponse.json({ ok: true, url });
    } catch (error) {
      console.error("[partner/artists] photo upload failed", error);
      return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось загрузить фото." }, { status: 400 });
    }
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const base = { partnerId: auth.partner.id, userId: auth.userId };
  const key = text(body?.key);
  try {
    switch (body?.action) {
      case "merge":
        await mergePartnerArtists(prisma, { ...base, from: text(body.from), into: text(body.into) });
        return NextResponse.json({ ok: true });
      case "unmerge":
        await unmergePartnerArtist(prisma, { ...base, key });
        return NextResponse.json({ ok: true });
      case "profile":
        if (!key) break;
        await updatePartnerArtistProfile(prisma, { ...base, key, name: body.name, photoUrl: body.photoUrl });
        return NextResponse.json({ ok: true });
      case "share": {
        if (!key) break;
        const token = await sharePartnerArtist(prisma, { ...base, key });
        return NextResponse.json({ ok: true, url: partnerArtistShareUrl(auth.partner.slug, token) });
      }
      case "revoke":
        if (!key) break;
        await revokePartnerArtistShare(prisma, { ...base, key });
        return NextResponse.json({ ok: true });
    }
  } catch (error) {
    if (error instanceof PartnerArtistError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
  return NextResponse.json({ error: "Неизвестное действие." }, { status: 400 });
}

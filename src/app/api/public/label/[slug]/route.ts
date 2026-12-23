import { partnerApiHasPlatform } from "@/lib/partner-api-plans";
import { NextResponse } from "next/server";

import { getActivePartnerBySlug, partnerHostFor } from "@/lib/partner-account";
import { absoluteUrl, apiReleaseStatus } from "@/lib/partner-api-v1";
import { readPartnerPlatformAccess, readPartnerPlatformSettings } from "@/lib/partner-platform";
import { listPartnerPlatformReleases } from "@/lib/partner-platform-release";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

/**
 * Public data for the widget on the partner's site (Tilda and the like): released releases with
 * covers and smart links, and the sign-in / sign-up addresses. Nothing private, no key needed.
 */
export async function GET(_request: Request, { params }: { params: { slug: string } }) {
  const partner = /^[a-z0-9-]{3,30}$/u.test(params.slug) ? await getActivePartnerBySlug(prisma, params.slug) : null;
  if (!partner) return NextResponse.json({ error: "not_found" }, { status: 404, headers: CORS });
  const access = await readPartnerPlatformAccess(prisma, partner.id);
  if (!partnerApiHasPlatform(access.state)) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: CORS });
  }
  const settings = await readPartnerPlatformSettings(prisma, partner.id);
  const host = settings.domain?.status === "active" ? settings.domain.host : partnerHostFor(partner.slug);
  const released = (await listPartnerPlatformReleases(prisma, partner.id)).filter((item) => apiReleaseStatus(item) === "approved").slice(0, 60);
  const links = await prisma.promo_links.findMany({ where: { releaseId: { in: released.map((item) => item.id) } }, select: { releaseId: true, shortName: true } });
  const linkBy = new Map(links.map((link) => [link.releaseId, `https://www.icecreammusic.net/l/${link.shortName}`]));
  return NextResponse.json(
    {
      brandName: partner.brandName,
      logoUrl: partner.logoUrl,
      accentColor: partner.accentColor,
      loginUrl: `https://${host}/login`,
      registerUrl: access.open ? `https://${host}/register` : null,
      releases: released.map((item) => ({
        title: item.title,
        performer: item.performer,
        releaseDate: item.date.slice(0, 10),
        coverUrl: absoluteUrl(item.coverUrl),
        url: linkBy.get(item.id) ?? null
      }))
    },
    { headers: { ...CORS, "Cache-Control": "public, max-age=300" } }
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { buildSmartLinkMetadata, SmartLinkPublicView } from "@/components/smart-link/smart-link-public-view";
import { getPartnerAccountByUser } from "@/lib/partner-account";
import { ensurePartnerShortCodes, partnerShortUrl } from "@/lib/partner-short-links";
import { prisma } from "@/lib/prisma";
import { decodeSmartLinkSlug } from "@/lib/smart-link-urls";

export const dynamic = "force-dynamic";

/**
 * A white-label platform's release opened by its long address: it moves to the label's short link,
 * so the page shows the label's brand and none of ours. Other releases stay here.
 */
async function labelAddressFor(slug: string): Promise<string | null> {
  const link = await prisma.promo_links
    .findFirst({ where: { shortName: slug }, select: { release: { select: { id: true, userId: true, roles: true } } } })
    .catch(() => null);
  const release = link?.release;
  const roles = release?.roles && typeof release.roles === "object" ? (release.roles as Record<string, unknown>) : null;
  if (!release || !roles?.partnerPlatform) return null;
  const partner = await getPartnerAccountByUser(prisma, release.userId).catch(() => null);
  if (!partner || partner.status !== "active") return null;
  const code = (await ensurePartnerShortCodes(prisma, [release.id]).catch(() => new Map<string, string>())).get(release.id);
  return code ? partnerShortUrl(partner.slug, code) : null;
}

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  return buildSmartLinkMetadata(decodeSmartLinkSlug(params.slug));
}

export default async function SmartLinkPublicPage({
  params,
  searchParams
}: {
  params: { slug: string };
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  const slug = decodeSmartLinkSlug(params.slug);
  const labelAddress = await labelAddressFor(slug);
  if (labelAddress) redirect(labelAddress);
  return <SmartLinkPublicView slug={slug} searchParams={searchParams} />;
}

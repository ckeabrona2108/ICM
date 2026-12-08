import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { buildSmartLinkMetadata, SmartLinkPublicView, type SmartLinkBrand } from "@/components/smart-link/smart-link-public-view";
import { getPartnerAccountByUser, partnerHostFor } from "@/lib/partner-account";
import {
  normalizeShortCode,
  partnerShortUrl,
  PARTNER_LINK_KINDS,
  PARTNER_LINK_LABEL,
  readPartnerLinks,
  resolvePartnerShortCode
} from "@/lib/partner-short-links";
import { prisma } from "@/lib/prisma";
import { getBaseUrl } from "@/lib/smart-link-service";

export const dynamic = "force-dynamic";

/**
 * A partner's short link: <slug>.icecreammusic.net/<code> is rewritten here by the middleware.
 * Cabinet on → the smart link page in the label's brand. Cabinet off → the usual /l/<slug> page
 * (a temporary redirect: the brand comes back when the cabinet is turned on again).
 */
type Resolved =
  | { kind: "brand"; slug: string; brand: SmartLinkBrand }
  | { kind: "redirect"; to: string }
  | { kind: "missing" };

const resolve = cache(async (partnerParam: string, codeParam: string): Promise<Resolved> => {
  const code = normalizeShortCode(codeParam);
  if (!code) return { kind: "missing" };
  const link = await resolvePartnerShortCode(prisma, code);
  if (!link?.promoSlug) return { kind: "missing" };
  const partner = await getPartnerAccountByUser(prisma, link.userId);
  if (!partner || partner.status !== "active") return { kind: "redirect", to: `${getBaseUrl()}/l/${encodeURIComponent(link.promoSlug)}` };
  // The label renamed its address: send the old one to the new subdomain.
  if (partner.slug !== partnerParam) return { kind: "redirect", to: partnerShortUrl(partner.slug, code) };
  const links = await readPartnerLinks(prisma, partner.id);
  return {
    kind: "brand",
    slug: link.promoSlug,
    brand: {
      name: partner.brandName,
      logoUrl: partner.logoUrl,
      tagline: partner.tagline,
      accent: partner.accentColor,
      url: `https://${partnerHostFor(partner.slug)}/${code}`,
      links: PARTNER_LINK_KINDS.flatMap((kind) => (links[kind] ? [{ label: PARTNER_LINK_LABEL[kind], url: links[kind]! }] : []))
    }
  };
});

export async function generateMetadata({ params }: { params: { partner: string; code: string } }): Promise<Metadata> {
  const resolved = await resolve(params.partner, params.code);
  if (resolved.kind !== "brand") return { title: "Релиз не найден" };
  return buildSmartLinkMetadata(resolved.slug, resolved.brand);
}

export default async function PartnerShortLinkPage({
  params,
  searchParams
}: {
  params: { partner: string; code: string };
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  const resolved = await resolve(params.partner, params.code);
  if (resolved.kind === "missing") notFound();
  if (resolved.kind === "redirect") redirect(resolved.to);
  return <SmartLinkPublicView slug={resolved.slug} searchParams={searchParams} brand={resolved.brand} />;
}

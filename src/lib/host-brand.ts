import type { Metadata } from "next";
import { headers } from "next/headers";
import { cache } from "react";

import { getActivePartnerBySlug, readPartnerSlugFromHost } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";

export interface HostBrand {
  brandName: string;
  logoUrl: string | null;
  accentColor: string;
}

/**
 * The label behind this request's address (northline.icecreammusic.net or its own domain), or null
 * on our own site. Once per request: the tab title, the icon and the head tags all ask.
 */
export const hostBrand = cache(async (): Promise<HostBrand | null> => {
  const slug = readPartnerSlugFromHost(headers().get("host"));
  if (!slug) return null;
  const partner = await getActivePartnerBySlug(prisma, slug).catch(() => null);
  if (!partner) return null;
  return { brandName: partner.brandName, logoUrl: partner.logoUrl, accentColor: partner.accentColor };
});

/** A tab icon for a label without a logo: the first letter on its colour. */
export function letterIcon(brand: HostBrand): string {
  const letter = (brand.brandName.trim().slice(0, 1) || "•").toUpperCase().replace(/[<>&"']/gu, "");
  const color = /^#[0-9a-f]{6}$/iu.test(brand.accentColor) ? brand.accentColor : "#7c3aed";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${color}"/><text x="32" y="43" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="34" font-weight="700" fill="#fff">${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * For the layouts a label's address serves (sign-in, sign-up, the cabinet): its name and icon in
 * the tab and link previews, none of ours. On our own site `ours` is returned as is.
 */
export async function labelAwareMetadata(ours: Metadata): Promise<Metadata> {
  const brand = await hostBrand();
  if (!brand) return ours;
  const icon = brand.logoUrl ?? letterIcon(brand);
  return {
    ...ours,
    applicationName: brand.brandName,
    title: { absolute: brand.brandName, template: `%s — ${brand.brandName}` },
    description: `Кабинет артиста ${brand.brandName}: релизы, статусы и начисления.`,
    authors: null,
    creator: null,
    publisher: null,
    keywords: null,
    openGraph: { type: "website", locale: "ru_RU", siteName: brand.brandName, title: brand.brandName, images: brand.logoUrl ? [{ url: brand.logoUrl, alt: brand.brandName }] : [] },
    twitter: { card: "summary", title: brand.brandName, images: brand.logoUrl ? [brand.logoUrl] : [] },
    robots: { index: false, follow: false },
    appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: brand.brandName },
    icons: { icon: [{ url: icon }], shortcut: [icon], apple: [{ url: icon }] }
  };
}

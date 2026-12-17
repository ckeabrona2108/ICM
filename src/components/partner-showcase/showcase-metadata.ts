import type { Metadata } from "next";
import { cache } from "react";

import { readPublicShowcase } from "@/lib/partner-showcase";
import { absoluteSiteUrl, SITE_NAME } from "@/lib/site-metadata";
import { showcaseMediaUrl } from "./showcase-links";

export const getPublicShowcase = cache(async (slug: string) => {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return null;
  return readPublicShowcase(slug);
});

/** The showcase on a partner's own address, found by the partner account's slug. */
export const getPartnerSiteShowcase = cache(async (partnerSlug: string) => {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return null;
  return readPublicShowcase(partnerSlug, "partner");
});

export const privateShowcaseMetadata: Metadata = {
  title: "Витрина партнёра",
  robots: { index: false, follow: false }
};

export function buildShowcaseMetadata(input: {
  title: string;
  description: string;
  /** Absolute address of the page: the partner's own site. */
  url: string;
  images: string[];
}): Metadata {
  const url = input.url;
  const image = absoluteSiteUrl(input.images.map(showcaseMediaUrl).find(Boolean) ?? "/icon-512.png");
  const description = input.description.replace(/\s+/gu, " ").trim().slice(0, 200);
  return {
    title: input.title,
    description,
    referrer: "same-origin",
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "ru_RU",
      url,
      title: input.title,
      description,
      images: [{ url: image, alt: input.title }]
    },
    twitter: {
      card: "summary_large_image",
      title: input.title,
      description,
      images: [image]
    }
  };
}

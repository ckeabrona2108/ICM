import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { PartnerShowcase } from "@/components/partner-showcase/partner-showcase";
import {
  buildShowcaseMetadata,
  getPartnerSiteShowcase,
  privateShowcaseMetadata
} from "@/components/partner-showcase/showcase-metadata";
import { ShowcaseViewTracker } from "@/components/partner-showcase/showcase-view-tracker";
import { readShowcaseLegacyAwards } from "@/lib/legacy/service";
import { partnerSiteUrl } from "@/lib/partner-site";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type PageProps = { params: { partner: string }; searchParams?: { ref?: string | string[] } };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const showcase = await getPartnerSiteShowcase(params.partner);
  if (!showcase) return privateShowcaseMetadata;
  const { profile } = showcase;
  return buildShowcaseMetadata({
    title: profile.brandName,
    description: profile.summary || profile.bio || `Услуги и портфолио ${profile.brandName}.`,
    url: partnerSiteUrl(showcase.partnerSlug),
    images: [profile.coverUrl, profile.logoUrl]
  });
}

/** The partner's own address (northline.icecreammusic.net) opens their showcase; the middleware sends it here. */
export default async function PartnerSitePage({ params, searchParams }: PageProps) {
  const showcase = await getPartnerSiteShowcase(params.partner);
  if (!showcase) {
    // Without a published showcase the address keeps its old job: the label's cabinet.
    const host = headers().get("host")?.split(":")[0]?.toLowerCase() ?? "";
    if (host.startsWith(`${params.partner}.`)) redirect("/dashboard");
    notFound();
  }
  const legacyAwards = await readShowcaseLegacyAwards(prisma, showcase.partnerSlug).catch(() => []);
  return (
    <>
      <PartnerShowcase
        showcase={showcase}
        legacyAwards={legacyAwards}
        requestsEnabled={process.env.PARTNER_REQUESTS_ENABLED === "true"}
        siteUrl={partnerSiteUrl(showcase.partnerSlug)}
        serviceHref={(slug) => partnerSiteUrl(showcase.partnerSlug, slug)}
      />
      {process.env.PARTNER_ANALYTICS_ENABLED === "true" ? (
        <ShowcaseViewTracker partnerSlug={showcase.profile.slug} referral={searchParams?.ref === "partner"} />
      ) : null}
    </>
  );
}

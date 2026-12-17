import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ShowcaseService } from "@/components/partner-showcase/partner-showcase";
import {
  buildShowcaseMetadata,
  getPartnerSiteShowcase,
  privateShowcaseMetadata
} from "@/components/partner-showcase/showcase-metadata";
import { ShowcaseViewTracker } from "@/components/partner-showcase/showcase-view-tracker";
import { partnerSiteUrl } from "@/lib/partner-site";

export const dynamic = "force-dynamic";

type PageProps = {
  params: { partner: string; serviceSlug: string };
  searchParams?: { ref?: string | string[] };
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const showcase = await getPartnerSiteShowcase(params.partner);
  const service = showcase?.services.find((item) => item.slug === params.serviceSlug);
  if (!showcase || !service) return privateShowcaseMetadata;
  const { profile } = showcase;
  return buildShowcaseMetadata({
    title: `${service.title} — ${profile.brandName}`,
    description: service.summary || service.description || `${service.title} от ${profile.brandName}.`,
    url: partnerSiteUrl(showcase.partnerSlug, service.slug),
    images: [service.imageUrl, profile.coverUrl, profile.logoUrl]
  });
}

export default async function PartnerSiteServicePage({ params, searchParams }: PageProps) {
  const showcase = await getPartnerSiteShowcase(params.partner);
  const service = showcase?.services.find((item) => item.slug === params.serviceSlug);
  if (!showcase || !service) notFound();
  return (
    <>
      <ShowcaseService
        showcase={showcase}
        service={service}
        requestsEnabled={process.env.PARTNER_REQUESTS_ENABLED === "true"}
        siteUrl={partnerSiteUrl(showcase.partnerSlug)}
        serviceUrl={partnerSiteUrl(showcase.partnerSlug, service.slug)}
      />
      {process.env.PARTNER_ANALYTICS_ENABLED === "true" ? (
        <ShowcaseViewTracker partnerSlug={showcase.profile.slug} serviceSlug={service.slug} referral={searchParams?.ref === "partner"} />
      ) : null}
    </>
  );
}

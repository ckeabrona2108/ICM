import { notFound, permanentRedirect } from "next/navigation";

import { getPublicShowcase } from "@/components/partner-showcase/showcase-metadata";
import { partnerSiteUrl } from "@/lib/partner-site";

export const dynamic = "force-dynamic";

/** Old service address: services now live on the partner's own address. */
export default async function LegacyShowcaseServicePage({
  params,
  searchParams
}: {
  params: { slug: string; serviceSlug: string };
  searchParams?: { ref?: string | string[] };
}) {
  const showcase = await getPublicShowcase(params.slug);
  const service = showcase?.services.find((item) => item.slug === params.serviceSlug);
  if (!showcase || !service) notFound();
  const url = new URL(partnerSiteUrl(showcase.partnerSlug, service.slug));
  if (searchParams?.ref === "partner") url.searchParams.set("ref", "partner");
  permanentRedirect(url.toString());
}

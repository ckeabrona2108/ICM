import { notFound, permanentRedirect } from "next/navigation";

import { getPublicShowcase } from "@/components/partner-showcase/showcase-metadata";
import { partnerSiteUrl } from "@/lib/partner-site";

export const dynamic = "force-dynamic";

/** Old showcase address: the showcase now lives on the partner's own address. */
export default async function LegacyShowcasePage({
  params,
  searchParams
}: {
  params: { slug: string };
  searchParams?: { ref?: string | string[] };
}) {
  const showcase = await getPublicShowcase(params.slug);
  if (!showcase) notFound();
  const url = new URL(partnerSiteUrl(showcase.partnerSlug));
  if (searchParams?.ref === "partner") url.searchParams.set("ref", "partner");
  permanentRedirect(url.toString());
}
